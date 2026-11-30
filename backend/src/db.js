// ---------------------------------------------------------------------------
// DynamoDB access: single-table design.
//
//  pk              sk            what                       indexes
//  REQ#<code>      A             request                    byOwner, queue (while open), byType
//  OFF#<code>      A             listing (offered item)     byOwner, queue (while unmatched), byType
//  RET#<code>      A             return code -> request     byType
//  NOTE#<id>       A             thank-you note             byOwner (HELPER#), byType
//  LOG             <ts>#<rand>   pickup log entry
//  RES             <ts>#<id>     shared notes / past paper
//  SURVEY#<year>   <hash>        belonging survey answers
//  META            STATE         semester, lifetime totals, archive
//
//  GSI byOwner : gsi1pk = OWNER#<ownerId> | HELPER#<ownerId>, gsi1sk
//  GSI queue   : gsi2pk = OPENREQ#<item> | AVAIL#<item>, gsi2sk (sparse: only while waiting)
//  GSI byType  : gsi3pk = TYPE#REQ|OFF|RET|NOTE, gsi3sk   (used for counts + semester wipe)
//
// No names or emails are ever written. ownerId is an HMAC of the email.
// ---------------------------------------------------------------------------
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { BatchWriteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

export const TABLE = process.env.TABLE;
export const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

export const get = async (pk, sk = 'A') => (await doc.send(new GetCommand({ TableName: TABLE, Key: { pk, sk }, ConsistentRead: true }))).Item;

export const put = (Item, ConditionExpression) => doc.send(new PutCommand({ TableName: TABLE, Item, ConditionExpression }));

export const update = (params) => doc.send(new UpdateCommand({ TableName: TABLE, ...params }));

export const transact = (items) =>
  doc.send(
    new TransactWriteCommand({
      TransactItems: items.map((x) => {
        const [kind, params] = Object.entries(x)[0];
        return { [kind]: { TableName: TABLE, ...params } };
      }),
    }),
  );

/** Query all pages (or up to `limit` items). */
export async function query(params, limit = Infinity) {
  const out = [];
  let ExclusiveStartKey;
  do {
    const r = await doc.send(new QueryCommand({ TableName: TABLE, ...params, ExclusiveStartKey }));
    out.push(...r.Items);
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey && out.length < limit);
  return out.slice(0, limit);
}

export const byType = (type) =>
  query({ IndexName: 'byType', KeyConditionExpression: 'gsi3pk = :p', ExpressionAttributeValues: { ':p': `TYPE#${type}` } });

export const byOwner = (prefix, ownerId) =>
  query({ IndexName: 'byOwner', KeyConditionExpression: 'gsi1pk = :p', ExpressionAttributeValues: { ':p': `${prefix}#${ownerId}` }, ScanIndexForward: false });

export const queue = (key, limit = 25) =>
  query({ IndexName: 'queue', KeyConditionExpression: 'gsi2pk = :p', ExpressionAttributeValues: { ':p': key }, ScanIndexForward: true, Limit: limit }, limit);

export async function batchDelete(keys) {
  for (let i = 0; i < keys.length; i += 25) {
    let RequestItems = { [TABLE]: keys.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } })) };
    for (let attempt = 0; attempt < 8 && RequestItems && Object.keys(RequestItems).length; attempt++) {
      const r = await doc.send(new BatchWriteCommand({ RequestItems }));
      RequestItems = r.UnprocessedItems;
      if (RequestItems && Object.keys(RequestItems).length) await new Promise((res) => setTimeout(res, 100 * 2 ** attempt));
    }
  }
}

export const isConditionFail = (e) => e?.name === 'ConditionalCheckFailedException' || e?.name === 'TransactionCanceledException';
