import { useEffect, useState } from 'react';
import api from './api/client';

interface TaskData {
  id: number;
  type: string;
  question_text: string;
  points: number;
  time_limit_minutes: number;
  deadline_at?: string | null;
  deadline_applies?: boolean;
  is_closed?: boolean;
}

interface TaskStartResponse {
  attempt_id: number;
  started_at: string;
  time_limit_minutes: number;
}

interface CaptureSummary {
  packet_count: number;
  packets: Array<Record<string, unknown>>;
}

interface Verdict {
  is_correct: boolean;
  expected?: unknown;
  errors?: string[];
  explanation?: string;
  recommendation?: string;
  screenshot_url?: string;
  capture_summary?: CaptureSummary;
}

interface TaskPageProps {
  taskId: number;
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

function TaskPage({ taskId, onBack }: TaskPageProps) {
  const [task, setTask] = useState<TaskData | null>(null);
  const [attempt, setAttempt] = useState<TaskStartResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [answer, setAnswer] = useState<Record<string, unknown>>({});
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState('');
  const [captureFile, setCaptureFile] = useState<File | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [error, setError] = useState('');
  const [currentTime, setCurrentTime] = useState(Date.now());

  useEffect(() => {
    let cancelled = false;

    const loadTaskAndStartAttempt = async () => {
      setLoading(true);
      setError('');
      setTask(null);
      setAttempt(null);
      setAnswer({});
      setScreenshotFile(null);
      setCaptureFile(null);
      setVerdict(null);

      try {
        const taskResponse = await api.get<TaskData>(`/tasks/${taskId}/`);

        if (cancelled) return;

        const loadedTask = taskResponse.data;
        setTask(loadedTask);
        setCurrentTime(Date.now());

        if (loadedTask.type === 'test') return;

        const attemptResponse = await api.post<TaskStartResponse>(
          `/tasks/${taskId}/start/`,
        );

        if (cancelled) return;

        setAttempt(attemptResponse.data);
        setCurrentTime(Date.now());
      } catch (requestError: any) {
        if (!cancelled) {
          setError(
            requestError?.response?.data?.detail
            || 'Не удалось загрузить задание или начать попытку.',
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadTaskAndStartAttempt();

    return () => {
      cancelled = true;
    };
  }, [taskId]);

  useEffect(() => {
    if (!attempt) return undefined;

    const timer = window.setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [attempt]);

  useEffect(() => {
    if (!screenshotFile) {
      setScreenshotPreview('');
      return undefined;
    }

    const previewUrl = URL.createObjectURL(screenshotFile);
    setScreenshotPreview(previewUrl);

    return () => URL.revokeObjectURL(previewUrl);
  }, [screenshotFile]);

  const deadlineReachedByClock = Boolean(
    task?.deadline_applies
    && task.deadline_at
    && currentTime >= Date.parse(task.deadline_at),
  );

  const isDeadlineClosed = Boolean(
    task?.is_closed || deadlineReachedByClock,
  );

  const attemptDeadline = attempt
    ? Date.parse(attempt.started_at)
      + attempt.time_limit_minutes * 60 * 1000
    : null;

  const secondsLeft = attemptDeadline === null
    ? null
    : Math.max(0, Math.ceil((attemptDeadline - currentTime) / 1000));

  const isTimeExpired = secondsLeft !== null && secondsLeft <= 0;
  const isClosed = isDeadlineClosed || isTimeExpired;

  const showVerdictAndReturn = (result: Verdict) => {
    setVerdict(result);

    window.setTimeout(() => {
      onBack();
    }, 1800);
  };

  const handleSubmit = async () => {
    if (!task || !attempt || submitting) return;

    setVerdict(null);
    setError('');

    if (isDeadlineClosed) {
      setError('Срок сдачи задания истёк. Отправка закрыта.');
      return;
    }

    if (isTimeExpired) {
      setError('Время выполнения задания истекло.');
      return;
    }

    if (task.type === 'test') {
      setError('Тесты нужно проходить через раздел «Тесты» темы.');
      return;
    }

    if (
      task.type === 'text'
      && !String(answer.value ?? '').trim()
    ) {
      setError('Введите ответ перед отправкой.');
      return;
    }

    if (
      task.type === 'calc'
      && !String(answer.value ?? '').trim()
    ) {
      setError('Введите ответ перед отправкой.');
      return;
    }

    if (
      task.type === 'cli'
      && !String(answer.commands ?? '').trim()
    ) {
      setError('Введите CLI-команды перед отправкой.');
      return;
    }

    if (task.type === 'capture' && !captureFile) {
      setError('Выберите файл PCAP, PCAPNG или CAP.');
      return;
    }

    if (screenshotFile && screenshotFile.size > 5 * 1024 * 1024) {
      setError('Размер скриншота не должен превышать 5 МБ.');
      return;
    }

    if (captureFile && captureFile.size > 16 * 1024 * 1024) {
      setError('Размер файла захвата не должен превышать 16 МБ.');
      return;
    }

    setSubmitting(true);

    try {
      if (task.type === 'capture' && captureFile) {
        const formData = new FormData();
        formData.append('capture', captureFile);
        formData.append('attempt_id', String(attempt.attempt_id));

        const response = await api.post<Verdict>(
          `/tasks/${taskId}/submit-capture/`,
          formData,
        );

        showVerdictAndReturn(response.data);
      } else if (task.type === 'cli') {
        let screenshotPath: string | undefined;

        if (screenshotFile) {
          const formData = new FormData();
          formData.append('image', screenshotFile);
          formData.append('attempt_id', String(attempt.attempt_id));

          const uploadResponse = await api.post<{
            path: string;
            url: string;
          }>(`/tasks/${taskId}/upload-screenshot/`, formData);

          screenshotPath = uploadResponse.data.path;
        }

        const response = await api.post<Verdict>(
          `/tasks/${taskId}/submit-cli/`,
          {
            attempt_id: attempt.attempt_id,
            answer: {
              commands: String(answer.commands ?? ''),
              ...(screenshotPath
                ? { screenshot_path: screenshotPath }
                : {}),
            },
          },
        );

        showVerdictAndReturn(response.data);
      } else {
        const response = await api.post<Verdict>(
          `/tasks/${taskId}/submit/`,
          {
            attempt_id: attempt.attempt_id,
            answer,
          },
        );

        showVerdictAndReturn(response.data);
      }
    } catch (requestError: any) {
      setError(
        requestError?.response?.data?.detail
        || requestError?.response?.data?.errors?.join?.(' ')
        || 'Не удалось отправить ответ. Проверьте соединение и попробуйте ещё раз.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '40px', textAlign: 'center' }}>
        Загрузка задания…
      </div>
    );
  }

  if (!task) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', color: '#b91c1c' }}>
        <p>{error || 'Задание не найдено.'}</p>
        <button type="button" onClick={onBack} style={backButtonStyle}>
          ← Назад к списку заданий
        </button>
      </div>
    );
  }

  const formattedDeadline = task.deadline_at
    ? new Date(task.deadline_at).toLocaleString('ru-RU')
    : null;

  const isTest = task.type === 'test';

  return (
    <main style={pageStyle}>
      <button type="button" onClick={onBack} style={backButtonStyle}>
        ← Назад к списку заданий
      </button>

      <h1 style={{ color: '#2563eb' }}>{task.question_text}</h1>

      <p style={{ color: '#6b7280' }}>
        Тип: {task.type} • Баллы: {task.points}
      </p>

      {formattedDeadline && (
        <p style={deadlineInfoStyle}>
          Срок сдачи: <strong>{formattedDeadline}</strong>
        </p>
      )}

      {!isTest && attempt && secondsLeft !== null && (
        <p style={timerStyle}>
          Осталось времени: {formatTime(secondsLeft)}
        </p>
      )}

      {isDeadlineClosed && (
        <div role="status" style={closedBannerStyle}>
          Срок сдачи истёк. Задание закрыто для отправки, но его условие
          доступно для просмотра.
        </div>
      )}

      {isTimeExpired && !isDeadlineClosed && (
        <div role="status" style={closedBannerStyle}>
          Время выполнения задания истекло. Отправка ответа закрыта.
        </div>
      )}

      {isTest ? (
        <div style={infoBannerStyle}>
          Это тест. Вернитесь к теме и откройте его в разделе «Тесты».
        </div>
      ) : !attempt ? (
        <div role="alert" style={errorStyle}>
          {error || 'Не удалось начать попытку выполнения задания.'}
        </div>
      ) : (
        <>
          {task.type === 'text' && (
            <div style={fieldsStyle}>
              <label style={labelStyle}>
                Ваш ответ:
                <textarea
                  disabled={isClosed || submitting}
                  value={String(answer.value ?? '')}
                  onChange={event =>
                    setAnswer({ ...answer, value: event.target.value })
                  }
                  rows={6}
                  placeholder="Введите ответ"
                  style={textAreaStyle}
                />
              </label>
            </div>
          )}

          {task.type === 'calc' && (
            <div style={fieldsStyle}>
              <label style={labelStyle}>
                Ответ:
                <input
                  type="text"
                  disabled={isClosed || submitting}
                  value={String(answer.value ?? '')}
                  onChange={event =>
                    setAnswer({ ...answer, value: event.target.value })
                  }
                  placeholder="Введите ответ одной строкой"
                  style={inputStyle}
                />
              </label>
            </div>
          )}

          {task.type === 'subnet' && (
            <div style={fieldsStyle}>
              <label style={labelStyle}>
                IP-адрес:
                <input
                  type="text"
                  disabled={isClosed || submitting}
                  value={String(answer.ip ?? '')}
                  onChange={event =>
                    setAnswer({ ...answer, ip: event.target.value })
                  }
                  placeholder="192.168.14.57"
                  style={inputStyle}
                />
              </label>

              <label style={labelStyle}>
                Маска (префикс):
                <input
                  type="number"
                  disabled={isClosed || submitting}
                  value={String(answer.mask ?? '')}
                  onChange={event =>
                    setAnswer({
                      ...answer,
                      mask: event.target.value
                        ? Number(event.target.value)
                        : '',
                    })
                  }
                  placeholder="27"
                  style={inputStyle}
                />
              </label>

              <label style={labelStyle}>
                Сетевой адрес:
                <input
                  type="text"
                  disabled={isClosed || submitting}
                  value={String(answer.network ?? '')}
                  onChange={event =>
                    setAnswer({ ...answer, network: event.target.value })
                  }
                  placeholder="192.168.14.32"
                  style={inputStyle}
                />
              </label>

              <label style={labelStyle}>
                Broadcast:
                <input
                  type="text"
                  disabled={isClosed || submitting}
                  value={String(answer.broadcast ?? '')}
                  onChange={event =>
                    setAnswer({ ...answer, broadcast: event.target.value })
                  }
                  placeholder="192.168.14.63"
                  style={inputStyle}
                />
              </label>

              <label style={labelStyle}>
                Количество доступных хостов:
                <input
                  type="number"
                  disabled={isClosed || submitting}
                  value={String(answer.hosts ?? '')}
                  onChange={event =>
                    setAnswer({ ...answer, hosts: event.target.value })
                  }
                  placeholder="30"
                  style={inputStyle}
                />
              </label>
            </div>
          )}

          {task.type === 'cli' && (
            <section style={cliSectionStyle}>
              <label style={labelStyle}>
                Введите CLI-команды — по одной на строку:
                <textarea
                  disabled={isClosed || submitting}
                  value={String(answer.commands ?? '')}
                  onChange={event =>
                    setAnswer({ ...answer, commands: event.target.value })
                  }
                  rows={8}
                  placeholder={'Например:\nipconfig\nping 192.168.1.1'}
                  style={cliInputStyle}
                  spellCheck={false}
                />
              </label>

              <label style={{ ...labelStyle, marginTop: '16px' }}>
                Скриншот выполнения (необязательно):
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={isClosed || submitting}
                  onChange={event => {
                    const file = event.target.files?.[0] || null;
                    setScreenshotFile(file);
                    event.target.value = '';
                  }}
                  style={fileInputStyle}
                />
                <span style={fileHintStyle}>
                  Поддерживаются PNG, JPG и WEBP. Максимальный размер — 5 МБ.
                </span>
              </label>

              {screenshotPreview && (
                <img
                  src={screenshotPreview}
                  alt="Предпросмотр прикреплённого скриншота"
                  style={screenshotPreviewStyle}
                />
              )}
            </section>
          )}

          {task.type === 'capture' && (
            <section style={fieldsStyle}>
              <label style={labelStyle}>
                Файл сетевого захвата:
                <input
                  type="file"
                  accept=".pcap,.pcapng,.cap"
                  disabled={isClosed || submitting}
                  onChange={event => {
                    setCaptureFile(event.target.files?.[0] || null);
                    event.target.value = '';
                  }}
                  style={fileInputStyle}
                />
                <span style={fileHintStyle}>
                  Поддерживаются PCAP, PCAPNG и CAP. Максимальный размер — 16 МБ.
                </span>
              </label>
              {captureFile && <p>Выбран файл: {captureFile.name}</p>}
            </section>
          )}

          {task.type !== 'text'
            && task.type !== 'calc'
            && task.type !== 'subnet'
            && task.type !== 'cli'
            && task.type !== 'capture' && (
              <p style={unsupportedStyle}>
                Для типа задания «{task.type}» форма ответа пока не настроена.
              </p>
          )}

          {!isClosed && (
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={submitting}
              style={{
                ...submitButtonStyle,
                opacity: submitting ? 0.7 : 1,
                cursor: submitting ? 'wait' : 'pointer',
              }}
            >
              {submitting ? 'Отправка…' : 'Проверить ответ'}
            </button>
          )}
        </>
      )}

      {error && <p role="alert" style={errorStyle}>{error}</p>}

      {verdict && (
        <section
          role="status"
          style={{
            marginTop: '25px',
            padding: '20px',
            borderRadius: '8px',
            background: verdict.is_correct ? '#f0fdf4' : '#fef2f2',
            border: `1px solid ${
              verdict.is_correct ? '#86efac' : '#fca5a5'
            }`,
          }}
        >
          <h3
            style={{
              marginTop: 0,
              color: verdict.is_correct ? '#166534' : '#991b1b',
            }}
          >
            {verdict.is_correct ? '✅ Верно!' : '❌ Ответ не совпал'}
          </h3>

          {verdict.errors && verdict.errors.length > 0 && (
            <div>
              <p style={{ marginBottom: '6px' }}>
                <strong>Проверка:</strong>
              </p>
              <ul style={{ marginTop: 0 }}>
                {verdict.errors.map((item, index) => (
                  <li key={index} style={{ color: '#991b1b' }}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {verdict.explanation && verdict.explanation.trim() && (
            <div style={explanationStyle}>
              <p style={{ marginTop: 0 }}>
                <strong>Объяснение:</strong>
              </p>
              <p style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>
                {verdict.explanation}
              </p>
            </div>
          )}

          {verdict.recommendation && verdict.recommendation.trim() && (
            <div style={recommendationStyle}>
              <p style={{ marginTop: 0 }}>
                <strong>Рекомендация:</strong>
              </p>
              <p style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>
                {verdict.recommendation}
              </p>
            </div>
          )}

          {verdict.expected != null && (
            <details style={{ marginTop: '14px' }}>
              <summary style={{ cursor: 'pointer' }}>
                Эталонные значения
              </summary>
              <pre style={expectedStyle}>
                {JSON.stringify(verdict.expected, null, 2)}
              </pre>
            </details>
          )}

          {verdict.capture_summary && (
            <details style={{ marginTop: '14px' }}>
              <summary style={{ cursor: 'pointer' }}>
                Разобранный захват: {verdict.capture_summary.packet_count} пак.
              </summary>
              <pre style={expectedStyle}>
                {JSON.stringify(verdict.capture_summary.packets, null, 2)}
              </pre>
            </details>
          )}
        </section>
      )}
    </main>
  );
}

const pageStyle = {
  maxWidth: '700px',
  margin: '40px auto',
  padding: '30px',
  fontFamily: 'Arial, sans-serif',
};

const backButtonStyle = {
  marginBottom: '20px',
  padding: '8px 16px',
  background: '#6b7280',
  color: 'white',
  border: 'none',
  borderRadius: '5px',
  cursor: 'pointer',
};

const fieldsStyle = {
  marginTop: '20px',
  display: 'grid',
  gap: '15px',
};

const labelStyle = {
  display: 'block',
  fontWeight: 'bold' as const,
};

const inputStyle = {
  display: 'block',
  width: '100%',
  marginTop: '5px',
  padding: '10px',
  border: '1px solid #ccc',
  borderRadius: '5px',
  boxSizing: 'border-box' as const,
  font: 'inherit',
  fontWeight: 'normal' as const,
};

const textAreaStyle = {
  ...inputStyle,
  minHeight: '140px',
  resize: 'vertical' as const,
};

const cliSectionStyle = {
  marginTop: '20px',
  padding: '18px',
  background: '#f9fafb',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
};

const cliInputStyle = {
  ...inputStyle,
  minHeight: '160px',
  resize: 'vertical' as const,
  fontFamily: 'Consolas, "Courier New", monospace',
  fontWeight: 'normal' as const,
};

const fileInputStyle = {
  display: 'block',
  width: '100%',
  marginTop: '8px',
  fontWeight: 'normal' as const,
};

const fileHintStyle = {
  display: 'block',
  marginTop: '6px',
  color: '#6b7280',
  fontSize: '13px',
  fontWeight: 'normal' as const,
};

const screenshotPreviewStyle = {
  display: 'block',
  maxWidth: '100%',
  maxHeight: '420px',
  objectFit: 'contain' as const,
  marginTop: '14px',
  border: '1px solid #d1d5db',
  borderRadius: '6px',
};

const unsupportedStyle = {
  marginTop: '20px',
  color: '#92400e',
};

const submitButtonStyle = {
  marginTop: '25px',
  padding: '12px 30px',
  background: '#2563eb',
  color: 'white',
  border: 'none',
  borderRadius: '5px',
  fontSize: '16px',
};

const deadlineInfoStyle = {
  padding: '10px 12px',
  color: '#374151',
  background: '#f3f4f6',
  borderRadius: '6px',
};

const timerStyle = {
  padding: '12px',
  color: '#92400e',
  background: '#fffbeb',
  border: '1px solid #fcd34d',
  borderRadius: '6px',
  fontWeight: 'bold' as const,
};

const closedBannerStyle = {
  margin: '16px 0',
  padding: '14px',
  color: '#991b1b',
  background: '#fef2f2',
  border: '1px solid #fca5a5',
  borderRadius: '6px',
};

const infoBannerStyle = {
  marginTop: '18px',
  padding: '14px',
  color: '#1e40af',
  background: '#eff6ff',
  border: '1px solid #bfdbfe',
  borderRadius: '6px',
};

const errorStyle = {
  color: '#dc2626',
  marginTop: '15px',
};

const explanationStyle = {
  marginTop: '14px',
  padding: '14px',
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: '6px',
  color: '#374151',
};

const recommendationStyle = {
  marginTop: '12px',
  padding: '14px',
  background: '#fffbeb',
  border: '1px solid #fcd34d',
  borderRadius: '6px',
  color: '#92400e',
};

const expectedStyle = {
  marginTop: '10px',
  padding: '10px',
  background: '#f9fafb',
  borderRadius: '5px',
  overflow: 'auto' as const,
};

export default TaskPage;
