import { useCallback, useEffect, useRef, useState } from 'react';
import api from './api/client';

interface QuizOption {
  id: string;
  text: string;
}

interface QuizQuestion {
  id: number;
  question_text: string;
  points: number;
  options: QuizOption[];
}

interface QuizStartResponse {
  attempt_id: number;
  quiz_title: string;
  time_limit_minutes: number;
  pass_percent: number;
  started_at: string;
  questions: QuizQuestion[];
}

interface QuizResult {
  score_percent: number;
  pass_percent: number;
  passed: boolean;
  earned_points: number;
  total_points: number;
  detail?: string;
  questions: Array<{
    task_id: number;
    is_correct: boolean;
    points: number;
    explanation?: string;
    recommendation?: string;
  }>;
}

interface QuizPageProps {
  quizId: number;
  onBack: () => void;
}

function formatTime(seconds: number): string {
  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;

  return `${String(minutes).padStart(2, '0')}:${String(
    remainingSeconds,
  ).padStart(2, '0')}`;
}

function QuizPage({ quizId, onBack }: QuizPageProps) {
  const [attempt, setAttempt] = useState<QuizStartResponse | null>(null);
  const [answers, setAnswers] = useState<
    Record<string, { value: string }>
  >({});
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [result, setResult] = useState<QuizResult | null>(null);
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [timeExpired, setTimeExpired] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  const [error, setError] = useState('');

  const startRequestRef = useRef<{
    quizId: number;
    promise: Promise<QuizStartResponse>;
  } | null>(null);
  const submittingRef = useRef(false);
  const resultRef = useRef<QuizResult | null>(null);
  const answersRef = useRef<Record<string, { value: string }>>({});
  const currentQuestionIndexRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    submittingRef.current = false;
    resultRef.current = null;
    answersRef.current = {};
    currentQuestionIndexRef.current = 0;

    setAttempt(null);
    setAnswers({});
    setCurrentQuestionIndex(0);
    setResult(null);
    setCurrentTime(Date.now());
    setLoading(true);
    setSubmitting(false);
    setTimeExpired(false);
    setSubmitFailed(false);
    setError('');

    let startPromise: Promise<QuizStartResponse>;

    if (startRequestRef.current?.quizId === quizId) {
      startPromise = startRequestRef.current.promise;
    } else {
      startPromise = api
        .post<QuizStartResponse>(`/quizzes/${quizId}/start/`)
        .then(response => response.data);

      startRequestRef.current = {
        quizId,
        promise: startPromise,
      };
    }

    startPromise
      .then(startedAttempt => {
        if (cancelled) return;

        setAttempt(startedAttempt);
        setCurrentTime(Date.now());
      })
      .catch((requestError: any) => {
        if (cancelled) return;

        setError(
          requestError?.response?.data?.detail
          || 'Не удалось начать тест.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [quizId]);

  const submitQuiz = useCallback(async (timedOut = false) => {
    if (
      !attempt
      || submittingRef.current
      || resultRef.current
    ) {
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitFailed(false);
    setError('');

    try {
      const response = await api.post<QuizResult>(
        `/quizzes/${quizId}/submit/`,
        {
          attempt_id: attempt.attempt_id,
          answers: answersRef.current,
        },
      );

      resultRef.current = response.data;
      setResult(response.data);
    } catch (requestError: any) {
      const responseData = requestError?.response?.data;

      if (
        typeof responseData?.score_percent === 'number'
        && typeof responseData?.passed === 'boolean'
      ) {
        const timeoutResult: QuizResult = {
          score_percent: responseData.score_percent,
          pass_percent: attempt.pass_percent,
          passed: responseData.passed,
          earned_points: responseData.earned_points ?? 0,
          total_points: responseData.total_points ?? 0,
          detail: responseData.detail,
          questions: Array.isArray(responseData.questions)
            ? responseData.questions
            : [],
        };

        resultRef.current = timeoutResult;
        setResult(timeoutResult);
        return;
      }

      setSubmitFailed(true);
      setError(
        responseData?.detail
        || (
          timedOut
            ? 'Не удалось автоматически отправить тест. Нажмите кнопку повтора.'
            : 'Не удалось отправить ответы. Проверьте соединение и попробуйте ещё раз.'
        ),
      );
    } finally {
      if (!resultRef.current) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  }, [attempt, quizId]);

  // Обновляем часы, но сам дедлайн не меняем при переходе между вопросами.
  useEffect(() => {
    if (!attempt || result) return undefined;

    const timer = window.setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [attempt, result]);

  const attemptDeadline = attempt
    ? Date.parse(attempt.started_at)
      + attempt.time_limit_minutes * 60 * 1000
    : null;

  const secondsLeft = attemptDeadline === null
    ? null
    : Math.max(0, Math.ceil((attemptDeadline - currentTime) / 1000));

  useEffect(() => {
    if (!attempt || result || secondsLeft === null || secondsLeft > 0) {
      return;
    }

    setTimeExpired(true);
    void submitQuiz(true);
  }, [attempt, result, secondsLeft, submitQuiz]);

  const selectAnswerAndAdvance = (
    questionId: number,
    value: string,
  ) => {
    if (
      !attempt
      || submittingRef.current
      || timeExpired
      || resultRef.current
    ) {
      return;
    }

    const index = currentQuestionIndexRef.current;
    const question = attempt.questions[index];

    if (!question || question.id !== questionId) {
      return;
    }

    const updatedAnswers = {
      ...answersRef.current,
      [String(questionId)]: { value },
    };

    // Сохраняем ответ до смены вопроса или отправки теста.
    answersRef.current = updatedAnswers;
    setAnswers(updatedAnswers);
    setError('');
    setSubmitFailed(false);

    const isLastQuestion = index === attempt.questions.length - 1;

    if (isLastQuestion) {
      void submitQuiz();
      return;
    }

    const nextIndex = index + 1;
    currentQuestionIndexRef.current = nextIndex;
    setCurrentQuestionIndex(nextIndex);
  };

  if (loading) {
    return <main style={pageStyle}>Подготовка теста…</main>;
  }

  if (!attempt) {
    return (
      <main style={pageStyle}>
        <button
          type="button"
          onClick={onBack}
          style={secondaryButtonStyle}
        >
          ← Назад
        </button>

        <p role="alert" style={errorStyle}>
          {error || 'Тест не удалось загрузить.'}
        </p>
      </main>
    );
  }

  const currentQuestion = attempt.questions[currentQuestionIndex];
  const isLastQuestion =
    currentQuestionIndex === attempt.questions.length - 1;
  const currentAnswer = currentQuestion
    ? answers[String(currentQuestion.id)]?.value
    : undefined;

  return (
    <main style={pageStyle}>
      <button
        type="button"
        onClick={onBack}
        style={secondaryButtonStyle}
      >
        ← Назад к карте
      </button>

      <h1>{attempt.quiz_title}</h1>
      <p>Проходной балл: {attempt.pass_percent}%</p>

      {!result && secondsLeft !== null && (
        <p style={timerStyle}>
          Осталось времени: {formatTime(secondsLeft)}
        </p>
      )}

      {error && (
        <p role="alert" style={errorStyle}>
          {error}
        </p>
      )}

      {result ? (
        <section style={resultStyle}>
          <h2>{result.passed ? 'Тест пройден!' : 'Тест не пройден'}</h2>

          <p>
            Результат: <strong>{result.score_percent}%</strong>
          </p>

          <p>
            Баллы: {result.earned_points} из {result.total_points}
          </p>

          {result.detail && <p>{result.detail}</p>}

          {result.questions.length > 0 && (
            <>
              <h3>Ответы</h3>

              <ul style={resultListStyle}>
                {result.questions.map((question, index) => (
                  <li key={question.task_id} style={resultItemStyle}>
                    <strong>Вопрос {index + 1}: </strong>
                    {question.is_correct ? 'верно' : 'неверно'}

                    {question.is_correct && (
                      <span> (+{question.points} б.)</span>
                    )}

                    {question.explanation && (
                      <p style={feedbackStyle}>
                        <strong>Объяснение:</strong>{' '}
                        {question.explanation}
                      </p>
                    )}

                    {!question.is_correct && question.recommendation && (
                      <p style={feedbackStyle}>
                        <strong>Рекомендация:</strong>{' '}
                        {question.recommendation}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}

          <button
            type="button"
            onClick={onBack}
            style={primaryButtonStyle}
          >
            Вернуться к карте
          </button>
        </section>
      ) : timeExpired ? (
        <section style={questionStyle}>
          <h2>Время теста истекло</h2>
          <p style={mutedStyle}>
            Если отправка не прошла, нажмите кнопку, чтобы повторить её.
          </p>

          <button
            type="button"
            onClick={() => void submitQuiz(true)}
            disabled={submitting}
            style={{
              ...primaryButtonStyle,
              opacity: submitting ? 0.65 : 1,
              cursor: submitting ? 'wait' : 'pointer',
            }}
          >
            {submitting ? 'Отправка…' : 'Повторить отправку'}
          </button>
        </section>
      ) : attempt.questions.length === 0 ? (
        <section style={questionStyle}>
          <p>В тесте нет вопросов.</p>

          <button
            type="button"
            onClick={() => void submitQuiz()}
            disabled={submitting}
            style={primaryButtonStyle}
          >
            {submitting ? 'Отправка…' : 'Завершить тест'}
          </button>
        </section>
      ) : currentQuestion ? (
        <>
          <p style={mutedStyle}>
            Вопрос {currentQuestionIndex + 1} из {attempt.questions.length}
          </p>

          <div
            style={questionProgressTrackStyle}
            role="progressbar"
            aria-label="Прогресс прохождения теста"
            aria-valuenow={
              ((currentQuestionIndex + 1) / attempt.questions.length) * 100
            }
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              style={{
                ...questionProgressBarStyle,
                width: `${
                  ((currentQuestionIndex + 1) / attempt.questions.length) * 100
                }%`,
              }}
            />
          </div>

          <section style={questionsStyle}>
            <fieldset
              key={currentQuestion.id}
              style={questionStyle}
              disabled={submitting || timeExpired}
            >
              <legend style={questionLegendStyle}>
                {currentQuestion.question_text}
              </legend>

              <span style={mutedStyle}>
                {currentQuestion.points} б.
              </span>

              {currentQuestion.options.map(option => (
                <label key={option.id} style={optionStyle}>
                  <input
                    type="radio"
                    name={`question-${currentQuestion.id}`}
                    value={option.id}
                    checked={currentAnswer === option.id}
                    onChange={() => {
                      selectAnswerAndAdvance(
                        currentQuestion.id,
                        option.id,
                      );
                    }}
                  />
                  <span>{option.text}</span>
                </label>
              ))}
            </fieldset>
          </section>

          <p style={mutedStyle} aria-live="polite">
            {submitting && isLastQuestion
              ? 'Ответ принят. Отправляем тест…'
              : 'Выберите ответ — следующий вопрос откроется автоматически.'}
          </p>

          {submitFailed && isLastQuestion && currentAnswer && (
            <button
              type="button"
              onClick={() => void submitQuiz()}
              disabled={submitting}
              style={{
                ...primaryButtonStyle,
                opacity: submitting ? 0.65 : 1,
                cursor: submitting ? 'wait' : 'pointer',
              }}
            >
              {submitting ? 'Отправка…' : 'Повторить отправку теста'}
            </button>
          )}
        </>
      ) : (
        <p role="alert" style={errorStyle}>
          Не удалось загрузить вопрос теста.
        </p>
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
  gap: '12px',
  minWidth: 0,
  padding: '16px',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
};

const questionLegendStyle = {
  padding: '0 4px',
  fontWeight: 'bold' as const,
  lineHeight: 1.5,
};

const optionStyle = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: '10px',
  padding: '10px',
  border: '1px solid #e5e7eb',
  borderRadius: '6px',
  cursor: 'pointer',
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

const questionProgressTrackStyle = {
  height: '8px',
  overflow: 'hidden',
  borderRadius: '999px',
  background: '#e5e7eb',
};

const questionProgressBarStyle = {
  height: '100%',
  borderRadius: '999px',
  background: '#2563eb',
  transition: 'width 0.2s ease',
};

const resultStyle = {
  display: 'grid',
  gap: '12px',
  marginTop: '24px',
  padding: '20px',
  background: '#f9fafb',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
};

const resultListStyle = {
  display: 'grid',
  gap: '12px',
  paddingLeft: '20px',
};

const resultItemStyle = {
  lineHeight: 1.5,
};

const feedbackStyle = {
  margin: '6px 0 0',
  color: '#4b5563',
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

export default QuizPage;
