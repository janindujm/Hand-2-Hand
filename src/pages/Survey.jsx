import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Loader, PageHead, useAction } from '../components/ui.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { submitSurvey, useApi } from '../lib/store.js';

export const SURVEY_QUESTIONS = ['q1', 'q2', 'q3', 'q4'];

export default function Survey() {
  const { t } = useI18n();
  const q = useApi('/me');
  const year = new Date().getFullYear();
  const [answers, setAnswers] = useState({});
  const action = useAction();

  const submit = (e) => {
    e.preventDefault();
    if (SURVEY_QUESTIONS.some((k) => !answers[k])) return action.setError('survey.incomplete');
    action.run(() => submitSurvey(SURVEY_QUESTIONS.map((k) => answers[k])));
  };

  return (
    <Loader q={q}>
      {({ surveyDone }) =>
        surveyDone ? (
          <div className="narrow">
            <div className="success-icon" aria-hidden>
              🙏
            </div>
            <PageHead title={t('survey.title', { year })} />
            <Alert tone="success">{t('survey.done')}</Alert>
            <Link to="/" className="btn primary block">
              {t('nav.home')}
            </Link>
          </div>
        ) : (
          <form className="narrow" onSubmit={submit}>
            <PageHead title={t('survey.title', { year })} sub={t('survey.sub')} />
            {SURVEY_QUESTIONS.map((k, idx) => (
              <fieldset key={k} className="card likert">
                <legend>
                  {idx + 1}. {t(`survey.${k}`)}
                </legend>
                <div className="likert-scale">
                  {[1, 2, 3, 4, 5].map((v) => (
                    <label key={v} className={answers[k] === v ? 'on' : ''}>
                      <input type="radio" name={k} value={v} checked={answers[k] === v} onChange={() => setAnswers({ ...answers, [k]: v })} />
                      <span>{v}</span>
                    </label>
                  ))}
                </div>
                <div className="likert-ends muted">
                  <span>{t('survey.low')}</span>
                  <span>{t('survey.high')}</span>
                </div>
              </fieldset>
            ))}
            <Alert tone="error">{action.error && t(action.error)}</Alert>
            <button className="btn primary block" disabled={action.busy}>
              {t('survey.submit')}
            </button>
          </form>
        )
      }
    </Loader>
  );
}
