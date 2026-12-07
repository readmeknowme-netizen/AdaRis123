import { useCallback, useEffect, useRef, useState } from 'react';
import api from './api/client';

interface ExamQuestion {
  id: number;
  question_text: string;
  points: number;
}

interface ExamAttempt {
  attempt_id: number;
  title: string;
  question_count: number;
  time_limit_minutes: number;
  pass_percent: number;
  started_at: string;
  questions: ExamQuestion[];
}

interface ExamResult {
  score_percent: number;
  pass_percent: number;
  passed: boolean;
  earned_points: number;
  total_points: number;
  tab_switch_count: number;
  time_expired: boolean;
  questions: Array<{
    task_id: number;
    is_correct: boolean;
    points: number;
    explanation?: string;
    recommendation?: string;
  }>;
}

interface FinalExamPageProps {
  onBack: () => void;
}

function FinalExamPage({ onBack }: FinalExamPageProps) {
  const [attempt, setAttempt] = useState<ExamAttempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, { value: string }>>({});
  const [result, setResult] = useState<ExamResult | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submittingRef = useRef(false);
  const answersRef = useRef(answers);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    let cancelled = false;

    api.post<ExamAttempt>('/final-exam/start/')
      .then(response => {
        if (!cancelled) {
          setAttempt(response.data);
          setSecondsLeft(response.data.time_limit_minutes * 60);
        }
      })
      .catch((requestError: any) => {
        if (!cancelled) {
          setError(
            requestError?.response?.data?.detail
            || 'Не удалось начать итоговый экзамен.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!attempt || result) {
      return undefined;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') {
        return;
      }

      void api.post('/final-exam/tab-event/', {
        attempt_id: attempt.attempt_id,
        event: 'tab_hidden',
      }).catch(() => {
        // Сбой регистрации события не блокирует выполнение экзамена.
      });
    };

    document.addEventListener(
      'visibilitychange',
      handleVisibilityChange,
    );

    return () => {
      document.removeEventListener(
        'visibilitychange',
        handleVisibilityChange,
      );
    };
  }, [attempt, result]);

  const submitExam = useCallback(async (timedOut = false) => {
    if (!attempt || result || submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError('');

    try {
      const response = await api.post<ExamResult>(
        '/final-exam/submit/',
        {
          attempt_id: attempt.attempt_id,
          answers: answersRef.current,
        },
      );

      setResult(response.data);
    } catch (requestError: any) {
      setError(
        requestError?.response?.data?.detail
        || (
          timedOut
            ? 'Не удалось отправить экзамен после окончания времени.'
            : 'Не удалось отправить ответы.'
        ),
      );
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [attempt, result]);

  useEffect(() => {
    if (!attempt || result || secondsLeft === null) {
      return undefined;
    }

    if (secondsLeft <= 0) {
      void submitExam(true);
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setSecondsLeft(current => (
        current === null ? null : current - 1
      ));
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [attempt, result, secondsLeft, submitExam]);

  const formatTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;

    return (
      `${String(minutes).padStart(2, '0')}:`
      + String(remainingSeconds).padStart(2, '0')
    );
  };

  if (loading) {
    return <main style={pageStyle}>Подготовка итогового экзамена…</main>;
  }

  if (!attempt) {
    return (
      <main style={pageStyle}>
        <button onClick={onBack} style={secondaryButtonStyle}>
          ← Назад
        </button>
        <p style={errorStyle}>
          {error || 'Не удалось загрузить экзамен.'}
        </p>
      </main>
    );
  }

  return (
    <main style={pageStyle}>
      <button onClick={onBack} style={secondaryButtonStyle}>
        ← Назад
      </button>

      <h1>{attempt.title}</h1>
      <p>
        Вопросов: {attempt.question_count}
        {' · '}
        Проходной балл: {attempt.pass_percent}%
      </p>

      {!result && secondsLeft !== null && (
        <p style={timerStyle}>
          Осталось времени: {formatTime(secondsLeft)}
        </p>
      )}

      {error && <p style={errorStyle}>{error}</p>}

      {result ? (
        <section style={resultStyle}>
          <h2>{result.passed ? 'Экзамен сдан!' : 'Экзамен не сдан'}</h2>

          {result.time_expired && <p>Время экзамена истекло.</p>}

          <p>
            Результат: <strong>{result.score_percent}%</strong>
          </p>
          <p>
            Баллы: {result.earned_points} из {result.total_points}
          </p>
          <p>
            Событий скрытия вкладки: {result.tab_switch_count}
          </p>

          <h3>Результаты по вопросам</h3>
          <ul>
            {result.questions.map(question => (
              <li key={question.task_id}>
                Вопрос #{question.task_id}:{' '}
                {question.is_correct ? 'верно' : 'неверно'}
                {question.explanation && (
                  <p>Объяснение: {question.explanation}</p>
                )}
                {question.recommendation && (
                  <p>Рекомендация: {question.recommendation}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          <section style={questionsStyle}>
            {attempt.questions.map((question, index) => (
              <label key={question.id} style={questionStyle}>
                <strong>
                  {index + 1}. {question.question_text}
                </strong>
                <span style={mutedStyle}>{question.points} б.</span>

                <input
                  type="text"
                  value={answers[String(question.id)]?.value || ''}
                  disabled={submitting}
                  onChange={event => {
                    const value = event.target.value;
                    setAnswers(previous => ({
                      ...previous,
                      [String(question.id)]: { value },
                    }));
                  }}
                  style={inputStyle}
                />
              </label>
            ))}
          </section>

          <button
            onClick={() => void submitExam()}
            disabled={submitting}
            style={{
              ...primaryButtonStyle,
              opacity: submitting ? 0.65 : 1,
            }}
          >
            {submitting ? 'Отправка…' : 'Завершить экзамен'}
          </button>
        </>
      )}
    </main>
  );
}

const pageStyle = {
  maxWidth: '760px',
  margin: '30px auto',
  padding: '20px',
  fontFamily: 'Arial, sans-serif',
};

const questionsStyle = {
  display: 'grid',
  gap: '16px',
  margin: '24px 0',
};

const questionStyle = {
  display: 'grid',
  gap: '10px',
  padding: '16px',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
};

const inputStyle = {
  width: '100%',
  padding: '10px',
  border: '1px solid #d1d5db',
  borderRadius: '6px',
  boxSizing: 'border-box' as const,
  font: 'inherit',
};

const primaryButtonStyle = {
  padding: '11px 18px',
  color: 'white',
  background: '#2563eb',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
};

const secondaryButtonStyle = {
  padding: '9px 14px',
  color: 'white',
  background: '#6b7280',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
};

const timerStyle = {
  padding: '12px',
  color: '#92400e',
  background: '#fffbeb',
  border: '1px solid #fcd34d',
  borderRadius: '6px',
  fontWeight: 'bold' as const,
};

const resultStyle = {
  marginTop: '24px',
  padding: '20px',
  background: '#f9fafb',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
};

const errorStyle = {
  padding: '12px',
  color: '#991b1b',
  background: '#fef2f2',
  border: '1px solid #fca5a5',
  borderRadius: '6px',
};

const mutedStyle = {
  color: '#6b7280',
  fontSize: '14px',
};

export default FinalExamPage;
