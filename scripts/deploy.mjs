#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Deploy Hand-2-Hand to AWS.
//
//   npm run deploy
//
// Creates what is missing, updates what exists (safe to run repeatedly):
//
//   Backend
//     - DynamoDB table (on-demand billing) with 3 GSIs
//     - IAM role for the Lambda (logs + this table only)
//     - Lambda function  (Node.js, code from backend/src)
//     - API Gateway HTTP API -> Lambda (throttled)
//   Frontend
//     - private S3 bucket + CloudFront (HTTPS), /api/* routed to the API
//
// Resource IDs are saved in deploy.config.json (gitignored: contains the AWS account ID).
// Secrets are saved in deploy.secrets.json (gitignored).
//
// Settings (environment variables, optional):
//   H2H_COORDINATOR_CODE          set/change the coordinator access code
//   H2H_ALLOWED_EMAIL_SUFFIXES    "*" (any email, default) or e.g. "@uni.ac.lk"
//   AWS_REGION / AWS_PROFILE      standard AWS CLI settings
// ---------------------------------------------------------------------------
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const CONFIG = path.join(ROOT, 'deploy.config.json');
const SECRETS = path.join(ROOT, 'deploy.secrets.json');
const BUILD = path.join(ROOT, '.build');

const NAME = 'hand2hand';
const TABLE = `${NAME}-data`;
const ROLE = `${NAME}-api-role`;
const FUNCTION = `${NAME}-api`;
const API_NAME = `${NAME}-api`;

// AWS managed policy IDs (identical in every account).
const CACHE_OPTIMIZED = '658327ea-f89d-4fab-a63d-7e88639e58f6';
const CACHE_DISABLED = '4135ea2d-6df8-44a3-9df3-4b5a84be39ad';
const ORIGIN_ALL_VIEWER_EXCEPT_HOST = 'b689b0a8-53d0-40ab-baf2-68738e2966ac';
const SECURITY_HEADERS = '67f7725c-6f97-4210-82d7-5512b31e9d03';

const log = (msg) => console.log(`\x1b[36m›\x1b[0m ${msg}`);
const fail = (msg) => {
  console.error(`\x1b[31m✖ ${msg}\x1b[0m`);
  process.exit(1);
};
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const readJson = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback);
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n');

// ------------------------------ AWS CLI -----------------------------------

const AWS = process.platform === 'win32' && fs.existsSync('C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe') ? 'C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe' : 'aws';

function aws(args, { json = true, inherit = false } = {}) {
  try {
    const out = execFileSync(AWS, json ? [...args, '--output', 'json'] : args, {
      encoding: 'utf8',
      stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
    if (inherit) return null;
    return json && out?.trim() ? JSON.parse(out) : out?.trim();
  } catch (e) {
    if (e.code === 'ENOENT') fail('AWS CLI not found. Install it and run `aws configure`.');
    throw new Error((e.stderr || e.message || '').toString().trim());
  }
}

/** Like aws(), but returns null when the error message contains `notFound`. */
function awsMaybe(args, notFound) {
  try {
    return aws(args);
  } catch (e) {
    if (e.message.includes(notFound)) return null;
    throw e;
  }
}

function tmpJson(obj) {
  const f = path.join(os.tmpdir(), `h2h-${crypto.randomBytes(4).toString('hex')}.json`);
  fs.writeFileSync(f, JSON.stringify(obj));
  return `file://${f}`;
}

// --------------------------- tiny zip writer ------------------------------

function zip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const n = Buffer.from(name);
    const body = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(8, 8); // deflate
    h.writeUInt16LE(0x21, 12); // 1980-01-01
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(body.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(n.length, 26);
    local.push(h, n, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE((3 << 8) | 20, 4); // made by unix
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(8, 10);
    c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(body.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE((0o100644 << 16) >>> 0, 38); // -rw-r--r--
    c.writeUInt32LE(offset, 42);
    central.push(c, n);
    offset += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

function buildLambdaZip() {
  const src = path.join(ROOT, 'backend', 'src');
  const entries = fs
    .readdirSync(src)
    .filter((f) => f.endsWith('.js'))
    .map((f) => ({ name: f, data: fs.readFileSync(path.join(src, f)) }));
  entries.push({ name: 'package.json', data: fs.readFileSync(path.join(ROOT, 'backend', 'package.json')) });
  fs.mkdirSync(BUILD, { recursive: true });
  const out = path.join(BUILD, 'api.zip');
  fs.writeFileSync(out, zip(entries));
  return out;
}

// ------------------------------- backend ----------------------------------

function ensureTable() {
  const existing = awsMaybe(['dynamodb', 'describe-table', '--table-name', TABLE], 'ResourceNotFoundException');
  if (existing) return existing.Table.TableArn;
  log(`Creating DynamoDB table ${TABLE} (on-demand)…`);
  const gsi = (IndexName, pk, sk) => ({
    IndexName,
    KeySchema: [
      { AttributeName: pk, KeyType: 'HASH' },
      { AttributeName: sk, KeyType: 'RANGE' },
    ],
    Projection: { ProjectionType: 'ALL' },
  });
  const attrs = ['pk', 'sk', 'gsi1pk', 'gsi1sk', 'gsi2pk', 'gsi2sk', 'gsi3pk', 'gsi3sk'].map((AttributeName) => ({ AttributeName, AttributeType: 'S' }));
  const r = aws([
    'dynamodb',
    'create-table',
    '--cli-input-json',
    tmpJson({
      TableName: TABLE,
      BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: attrs,
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
      GlobalSecondaryIndexes: [gsi('byOwner', 'gsi1pk', 'gsi1sk'), gsi('queue', 'gsi2pk', 'gsi2sk'), gsi('byType', 'gsi3pk', 'gsi3sk')],
      SSESpecification: { Enabled: true },
      Tags: [{ Key: 'project', Value: 'hand-2-hand' }],
    }),
  ]);
  aws(['dynamodb', 'wait', 'table-exists', '--table-name', TABLE], { json: false });
  return r.TableDescription.TableArn;
}

function ensureRole(tableArn) {
  let role = awsMaybe(['iam', 'get-role', '--role-name', ROLE], 'NoSuchEntity');
  let created = false;
  if (!role) {
    log(`Creating IAM role ${ROLE}…`);
    role = aws([
      'iam',
      'create-role',
      '--role-name',
      ROLE,
      '--assume-role-policy-document',
      tmpJson({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }] }),
    ]);
    aws(['iam', 'attach-role-policy', '--role-name', ROLE, '--policy-arn', 'arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'], { json: false });
    created = true;
  }
  // Least privilege: only the item operations the API uses, only on this table and its indexes.
  aws(
    [
      'iam',
      'put-role-policy',
      '--role-name',
      ROLE,
      '--policy-name',
      'dynamodb-access',
      '--policy-document',
      tmpJson({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query', 'dynamodb:BatchWriteItem', 'dynamodb:ConditionCheckItem'],
            Resource: [tableArn, `${tableArn}/index/*`],
          },
        ],
      }),
    ],
    { json: false },
  );
  return { arn: role.Role.Arn, created };
}

function loadSecrets(existingEnv) {
  const s = readJson(SECRETS, {});
  s.tokenSecret ||= existingEnv?.TOKEN_SECRET || crypto.randomBytes(32).toString('base64url');
  s.coordinatorCode = process.env.H2H_COORDINATOR_CODE || s.coordinatorCode || existingEnv?.COORDINATOR_CODE || `H2H-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  writeJson(SECRETS, s);
  return s;
}

function ensureFunction(roleArn, roleCreated, env) {
  const zipFile = buildLambdaZip();
  const environment = tmpJson({ Variables: env });
  const existing = awsMaybe(['lambda', 'get-function', '--function-name', FUNCTION], 'ResourceNotFoundException');

  if (!existing) {
    log(`Creating Lambda function ${FUNCTION}…`);
    if (roleCreated) sleep(10_000); // new IAM roles take a few seconds to become usable
    for (let i = 0; ; i++) {
      try {
        aws([
          'lambda',
          'create-function',
          '--function-name',
          FUNCTION,
          '--runtime',
          'nodejs22.x',
          '--architectures',
          'arm64',
          '--handler',
          'index.handler',
          '--role',
          roleArn,
          '--zip-file',
          `fileb://${zipFile}`,
          '--timeout',
          '15',
          '--memory-size',
          '256',
          '--environment',
          environment,
          '--tags',
          'project=hand-2-hand',
        ]);
        break;
      } catch (e) {
        if (i < 8 && e.message.includes('cannot be assumed')) {
          sleep(5_000);
          continue;
        }
        throw e;
      }
    }
    aws(['lambda', 'wait', 'function-active-v2', '--function-name', FUNCTION], { json: false });
  } else {
    log('Updating Lambda code…');
    aws(['lambda', 'update-function-code', '--function-name', FUNCTION, '--zip-file', `fileb://${zipFile}`]);
    aws(['lambda', 'wait', 'function-updated-v2', '--function-name', FUNCTION], { json: false });
    aws(['lambda', 'update-function-configuration', '--function-name', FUNCTION, '--environment', environment]);
    aws(['lambda', 'wait', 'function-updated-v2', '--function-name', FUNCTION], { json: false });
  }
  return aws(['lambda', 'get-function', '--function-name', FUNCTION]).Configuration.FunctionArn;
}

function ensureApi(cfg, functionArn, account, region) {
  if (cfg.backend?.apiId && awsMaybe(['apigatewayv2', 'get-api', '--api-id', cfg.backend.apiId], 'NotFoundException')) return cfg.backend;
  log('Creating API Gateway HTTP API…');
  const api = aws(['apigatewayv2', 'create-api', '--name', API_NAME, '--protocol-type', 'HTTP', '--target', functionArn]);
  aws(
    [
      'lambda',
      'add-permission',
      '--function-name',
      FUNCTION,
      '--statement-id',
      `apigw-${api.ApiId}`,
      '--action',
      'lambda:InvokeFunction',
      '--principal',
      'apigateway.amazonaws.com',
      '--source-arn',
      `arn:aws:execute-api:${region}:${account}:${api.ApiId}/*/*`,
    ],
    { json: false },
  );
  // Basic abuse protection: cap the request rate for the whole API.
  aws(['apigatewayv2', 'update-stage', '--api-id', api.ApiId, '--stage-name', '$default', '--default-route-settings', 'ThrottlingBurstLimit=100,ThrottlingRateLimit=50']);
  return { apiId: api.ApiId, apiEndpoint: api.ApiEndpoint };
}

// ------------------------------- frontend ---------------------------------

function createFrontend(account, region) {
  const suffix = crypto.randomBytes(3).toString('hex');
  const bucket = `${NAME}-web-${account}-${suffix}`;

  log(`Creating private S3 bucket ${bucket}…`);
  aws(['s3api', 'create-bucket', '--bucket', bucket, '--region', region, ...(region === 'us-east-1' ? [] : ['--create-bucket-configuration', `LocationConstraint=${region}`])]);
  aws(['s3api', 'put-public-access-block', '--bucket', bucket, '--public-access-block-configuration', 'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true'], { json: false });

  log('Creating CloudFront Origin Access Control…');
  const oac = aws([
    'cloudfront',
    'create-origin-access-control',
    '--origin-access-control-config',
    tmpJson({ Name: `${NAME}-oac-${suffix}`, Description: 'Hand-2-Hand S3 access', SigningProtocol: 'sigv4', SigningBehavior: 'always', OriginAccessControlOriginType: 's3' }),
  ]).OriginAccessControl.Id;

  log('Creating CloudFront distribution…');
  const spa = (code) => ({ ErrorCode: code, ResponsePagePath: '/index.html', ResponseCode: '200', ErrorCachingMinTTL: 0 });
  const dist = aws([
    'cloudfront',
    'create-distribution',
    '--distribution-config',
    tmpJson({
      CallerReference: `${NAME}-${Date.now()}`,
      Comment: 'Hand-2-Hand web app',
      Enabled: true,
      DefaultRootObject: 'index.html',
      HttpVersion: 'http2and3',
      IsIPV6Enabled: true,
      PriceClass: 'PriceClass_200',
      Origins: { Quantity: 1, Items: [{ Id: 's3-origin', DomainName: `${bucket}.s3.${region}.amazonaws.com`, OriginAccessControlId: oac, S3OriginConfig: { OriginAccessIdentity: '' } }] },
      DefaultCacheBehavior: {
        TargetOriginId: 's3-origin',
        ViewerProtocolPolicy: 'redirect-to-https',
        CachePolicyId: CACHE_OPTIMIZED,
        ResponseHeadersPolicyId: SECURITY_HEADERS,
        Compress: true,
        AllowedMethods: { Quantity: 2, Items: ['GET', 'HEAD'], CachedMethods: { Quantity: 2, Items: ['GET', 'HEAD'] } },
      },
      // SPA deep links. (Because of this, the API never returns 403/404.)
      CustomErrorResponses: { Quantity: 2, Items: [spa(403), spa(404)] },
    }),
  ]).Distribution;

  aws(
    [
      's3api',
      'put-bucket-policy',
      '--bucket',
      bucket,
      '--policy',
      tmpJson({
        Version: '2012-10-17',
        Statement: [
          {
            Sid: 'AllowCloudFrontRead',
            Effect: 'Allow',
            Principal: { Service: 'cloudfront.amazonaws.com' },
            Action: 's3:GetObject',
            Resource: `arn:aws:s3:::${bucket}/*`,
            Condition: { StringEquals: { 'AWS:SourceArn': dist.ARN } },
          },
        ],
      }),
    ],
    { json: false },
  );
  return { region, bucket, distributionId: dist.Id, domain: dist.DomainName, url: `https://${dist.DomainName}`, createdAt: new Date().toISOString() };
}

/** Route /api/* on the CloudFront distribution to the HTTP API (same origin, no CORS). */
function ensureApiRoute(distributionId, apiEndpoint) {
  const { ETag, DistributionConfig: dc } = aws(['cloudfront', 'get-distribution-config', '--id', distributionId]);
  const apiHost = new URL(apiEndpoint).host;
  const hasOrigin = dc.Origins.Items.some((o) => o.Id === 'api-origin' && o.DomainName === apiHost);
  const hasBehavior = (dc.CacheBehaviors?.Items || []).some((b) => b.PathPattern === '/api/*');
  if (hasOrigin && hasBehavior) return false;

  log('Routing /api/* through CloudFront to the API…');
  dc.Origins.Items = dc.Origins.Items.filter((o) => o.Id !== 'api-origin');
  dc.Origins.Items.push({
    Id: 'api-origin',
    DomainName: apiHost,
    OriginPath: '',
    CustomHeaders: { Quantity: 0 },
    CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only', OriginSslProtocols: { Quantity: 1, Items: ['TLSv1.2'] }, OriginReadTimeout: 30, OriginKeepaliveTimeout: 5 },
    ConnectionAttempts: 3,
    ConnectionTimeout: 10,
    OriginShield: { Enabled: false },
    OriginAccessControlId: '',
  });
  dc.Origins.Quantity = dc.Origins.Items.length;
  const behaviors = (dc.CacheBehaviors?.Items || []).filter((b) => b.PathPattern !== '/api/*');
  behaviors.push({
    PathPattern: '/api/*',
    TargetOriginId: 'api-origin',
    ViewerProtocolPolicy: 'https-only',
    CachePolicyId: CACHE_DISABLED,
    OriginRequestPolicyId: ORIGIN_ALL_VIEWER_EXCEPT_HOST,
    ResponseHeadersPolicyId: SECURITY_HEADERS,
    Compress: true,
    // update-distribution needs these spelled out (create-distribution defaults them).
    SmoothStreaming: false,
    FieldLevelEncryptionId: '',
    TrustedSigners: { Enabled: false, Quantity: 0 },
    TrustedKeyGroups: { Enabled: false, Quantity: 0 },
    LambdaFunctionAssociations: { Quantity: 0 },
    FunctionAssociations: { Quantity: 0 },
    AllowedMethods: {
      Quantity: 7,
      Items: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'POST', 'PATCH', 'DELETE'],
      CachedMethods: { Quantity: 2, Items: ['GET', 'HEAD'] },
    },
  });
  dc.CacheBehaviors = { Quantity: behaviors.length, Items: behaviors };
  aws(['cloudfront', 'update-distribution', '--id', distributionId, '--if-match', ETag, '--distribution-config', tmpJson(dc)]);
  return true;
}

// --------------------------------- main -----------------------------------

function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) fail('dist/ not found. Run `npm run build` first (npm run deploy does this for you).');

  let account;
  try {
    account = aws(['sts', 'get-caller-identity']).Account;
  } catch (e) {
    fail(`AWS CLI is not signed in. Run \`aws configure\`.\n${e.message}`);
  }

  let cfg = readJson(CONFIG, null);
  const region = cfg?.region || process.env.AWS_REGION || aws(['configure', 'get', 'region'], { json: false }) || 'us-east-1';
  let freshDistribution = false;
  if (!cfg) {
    cfg = createFrontend(account, region);
    freshDistribution = true;
    writeJson(CONFIG, cfg);
  }

  // ---- backend ----
  const tableArn = ensureTable();
  const role = ensureRole(tableArn);
  const existingEnv = awsMaybe(['lambda', 'get-function-configuration', '--function-name', FUNCTION], 'ResourceNotFoundException')?.Environment?.Variables;
  const secrets = loadSecrets(existingEnv);
  const allowed = process.env.H2H_ALLOWED_EMAIL_SUFFIXES || cfg.allowedEmailSuffixes || '*';
  const functionArn = ensureFunction(role.arn, role.created, {
    TABLE,
    TOKEN_SECRET: secrets.tokenSecret,
    COORDINATOR_CODE: secrets.coordinatorCode,
    ALLOWED_EMAIL_SUFFIXES: allowed,
    NODE_OPTIONS: '--enable-source-maps',
  });
  cfg.backend = { ...ensureApi(cfg, functionArn, account, region), table: TABLE, function: FUNCTION };
  cfg.allowedEmailSuffixes = allowed;
  writeJson(CONFIG, cfg);
  const routeChanged = ensureApiRoute(cfg.distributionId, cfg.backend.apiEndpoint);

  // ---- frontend ----
  const s3 = `s3://${cfg.bucket}`;
  log('Uploading hashed assets (cached for 1 year)…');
  aws(['s3', 'sync', path.join(DIST, 'assets'), `${s3}/assets`, '--delete', '--cache-control', 'public,max-age=31536000,immutable', '--only-show-errors', '--region', cfg.region], { json: false, inherit: true });
  log('Uploading index.html and other files (always revalidated)…');
  aws(['s3', 'sync', DIST, s3, '--delete', '--exclude', 'assets/*', '--cache-control', 'no-cache', '--only-show-errors', '--region', cfg.region], { json: false, inherit: true });

  if (!freshDistribution) {
    log('Invalidating CloudFront cache…');
    aws(['cloudfront', 'create-invalidation', '--distribution-id', cfg.distributionId, '--paths', '/*']);
  }

  console.log(`\n\x1b[32m✔ Deployed.\x1b[0m  ${cfg.url}`);
  console.log(`  API:               ${cfg.url}/api  (direct: ${cfg.backend.apiEndpoint})`);
  console.log(`  Coordinator code:  saved in deploy.secrets.json`);
  console.log(`  Allowed emails:    ${allowed === '*' ? 'any' : allowed}`);
  if (freshDistribution || routeChanged) console.log('  CloudFront is applying changes: allow ~5–10 minutes before everything is live.');
}

main();
