import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import api from './api/client';

interface LoginPageProps {
  onSuccess: () => void;
}

interface RegistrationAvailability {
  enabled: boolean;
}

type Mode = 'login' | 'register' | 'request-reset' | 'confirm-reset';

function getErrorMessage(error: unknown, fallback: string): string {
  if (
    typeof error === 'object'
    && error !== null
    && 'response' in error
  ) {
    const response = (
      error as {
        response?: {
          status?: number;
          data?: { detail?: unknown };
        };
      }
    ).response;

    const detail = response?.data?.detail;

    if (Array.isArray(detail)) {
      return detail.join(' ');
    }

    if (typeof detail === 'string') {
      return detail;
    }

    if (response?.status === 503) {
      return 'Платформа временно находится на техническом обслуживании.';
    }
  }

  return fallback;
}

function LoginPage({ onSuccess }: LoginPageProps) {
  const resetParams = new URLSearchParams(window.location.search);
  const initialResetUid = resetParams.get('uid') || '';
  const initialResetToken = resetParams.get('token') || '';
  const hasResetLink = Boolean(initialResetUid && initialResetToken);

  const [mode, setMode] = useState<Mode>(
    hasResetLink ? 'confirm-reset' : 'login',
  );
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetUid, setResetUid] = useState(initialResetUid);
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [registrationEnabled, setRegistrationEnabled] = useState(false);
  const [checkingRegistration, setCheckingRegistration] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api.get<RegistrationAvailability>('/auth/register/')
      .then(response => {
        setRegistrationEnabled(response.data.enabled);
      })
      .catch(() => {
        setRegistrationEnabled(false);
      })
      .finally(() => {
        setCheckingRegistration(false);
      });
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');

    if (mode === 'register' && password !== confirmPassword) {
      setError('Пароли не совпадают.');
      return;
    }

    if (mode === 'confirm-reset' && password !== confirmPassword) {
      setError('Пароли не совпадают.');
      return;
    }

    setSubmitting(true);

    try {
      if (mode === 'request-reset') {
        const response = await api.post('/auth/password-reset/', {
          email: email.trim(),
        });

        setNotice(
          response.data.detail
          || 'Если аккаунт с таким email существует, письмо отправлено.',
        );
        return;
      }

      if (mode === 'confirm-reset') {
        const response = await api.post(
          '/auth/password-reset/confirm/',
          {
            uid: resetUid,
            token: resetToken,
            password,
          },
        );

        setPassword('');
        setConfirmPassword('');
        setNotice(response.data.detail || 'Пароль изменён.');
        setMode('login');
        setResetUid('');
        setResetToken('');

        window.history.replaceState(
          {},
          document.title,
          window.location.pathname,
        );
        return;
      }

      if (mode === 'register') {
        await api.post('/auth/register/', {
          username: username.trim(),
          email: email.trim(),
          password,
        });

        setPassword('');
        setConfirmPassword('');
        setMode('login');
        setNotice(
          'Аккаунт создан. Теперь войдите с вашим логином и паролем.',
        );
        return;
      }

      const response = await api.post('/auth/login/', {
        username: username.trim(),
        password,
      });

      localStorage.setItem('access_token', response.data.access);
      localStorage.setItem('refresh_token', response.data.refresh);
      onSuccess();
    } catch (requestError: unknown) {
      setError(
        getErrorMessage(
          requestError,
          mode === 'login'
            ? 'Неверный логин или пароль.'
            : mode === 'register'
              ? 'Не удалось создать аккаунт.'
              : mode === 'request-reset'
                ? 'Не удалось отправить запрос. Попробуйте ещё раз.'
                : 'Не удалось изменить пароль. Проверьте ссылку и пароль.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (nextMode: Mode) => {
    setMode(nextMode);
    setError('');
    setNotice('');
    setPassword('');
    setConfirmPassword('');
  };

  const isPasswordForm =
    mode === 'login'
    || mode === 'register'
    || mode === 'confirm-reset';

  return (
    <main style={pageStyle}>
      <h2 style={titleStyle}>
        {mode === 'login'
          ? '🔐 Вход в АОС'
          : mode === 'register'
            ? 'Создание аккаунта'
            : mode === 'request-reset'
              ? 'Восстановление пароля'
              : 'Новый пароль'}
      </h2>

      <p style={subtitleStyle}>
        Автоматизированная обучающая система
      </p>

      {notice && <p role="status" style={noticeStyle}>{notice}</p>}
      {error && <p role="alert" style={errorStyle}>{error}</p>}

      {mode === 'register' && (
        <p style={helperStyle}>
          После регистрации будет создан аккаунт обучающегося.
        </p>
      )}

      {mode === 'request-reset' && (
        <p style={helperStyle}>
          Укажите email, который вы добавили в аккаунт. Если он привязан
          к активной учётной записи, на него придёт ссылка для смены пароля.
        </p>
      )}

      {mode === 'confirm-reset' && (
        <p style={helperStyle}>
          Придумайте новый пароль и повторите его.
        </p>
      )}

      <form onSubmit={handleSubmit}>
        {mode === 'login' && (
          <label style={labelStyle}>
            Логин
            <input
              type="text"
              value={username}
              onChange={event => setUsername(event.target.value)}
              required
              autoComplete="username"
              style={inputStyle}
            />
          </label>
        )}

        {(mode === 'register' || mode === 'request-reset') && (
          <label style={labelStyle}>
            Электронная почта
            <input
              type="email"
              value={email}
              onChange={event => setEmail(event.target.value)}
              required={mode === 'request-reset'}
              autoComplete="email"
              style={inputStyle}
              placeholder={
                mode === 'register' ? 'Необязательно' : 'name@example.com'
              }
            />
          </label>
        )}

        {isPasswordForm && (
          <label style={labelStyle}>
            {mode === 'confirm-reset' ? 'Новый пароль' : 'Пароль'}
            <input
              type="password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              required
              autoComplete={
                mode === 'login' ? 'current-password' : 'new-password'
              }
              style={inputStyle}
            />
          </label>
        )}

        {(mode === 'register' || mode === 'confirm-reset') && (
          <label style={labelStyle}>
            Повторите пароль
            <input
              type="password"
              value={confirmPassword}
              onChange={event => setConfirmPassword(event.target.value)}
              required
              autoComplete="new-password"
              style={inputStyle}
            />
          </label>
        )}

        <button
          type="submit"
          disabled={submitting}
          style={{
            ...submitButtonStyle,
            opacity: submitting ? 0.7 : 1,
            cursor: submitting ? 'wait' : 'pointer',
          }}
        >
          {submitting
            ? 'Подождите…'
            : mode === 'login'
              ? 'Войти'
              : mode === 'register'
                ? 'Создать аккаунт'
                : mode === 'request-reset'
                  ? 'Отправить ссылку'
                  : 'Сохранить новый пароль'}
        </button>
      </form>

      {mode === 'login' && (
        <button
          type="button"
          onClick={() => switchMode('request-reset')}
          style={switchButtonStyle}
        >
          Забыли пароль?
        </button>
      )}

      {mode === 'login' && registrationEnabled && (
        <button
          type="button"
          onClick={() => switchMode('register')}
          style={switchButtonStyle}
        >
          Создать аккаунт
        </button>
      )}

      {(mode === 'register'
        || mode === 'request-reset'
        || mode === 'confirm-reset') && (
        <button
          type="button"
          onClick={() => switchMode('login')}
          style={switchButtonStyle}
        >
          Вернуться ко входу
        </button>
      )}

      {!checkingRegistration
        && !registrationEnabled
        && mode === 'login' && (
          <p style={helperStyle}>
            Самостоятельная регистрация сейчас недоступна.
          </p>
      )}
    </main>
  );
}

const pageStyle = {
  maxWidth: '400px',
  margin: '80px auto',
  padding: '30px',
  border: '1px solid #ddd',
  borderRadius: '10px',
  fontFamily: 'Arial, sans-serif',
  boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
};

const titleStyle = {
  marginTop: 0,
  color: '#2563eb',
  textAlign: 'center' as const,
};

const subtitleStyle = {
  marginBottom: '24px',
  color: '#666',
  fontSize: '14px',
  textAlign: 'center' as const,
};

const labelStyle = {
  display: 'grid',
  gap: '6px',
  marginBottom: '16px',
  fontWeight: 'bold' as const,
};

const inputStyle = {
  width: '100%',
  padding: '10px',
  boxSizing: 'border-box' as const,
  border: '1px solid #ccc',
  borderRadius: '5px',
  font: 'inherit',
  fontWeight: 'normal' as const,
};

const submitButtonStyle = {
  width: '100%',
  padding: '12px',
  background: '#2563eb',
  color: 'white',
  border: 'none',
  borderRadius: '5px',
  cursor: 'pointer',
  fontSize: '16px',
};

const switchButtonStyle = {
  width: '100%',
  marginTop: '12px',
  padding: '10px',
  background: 'white',
  color: '#2563eb',
  border: '1px solid #2563eb',
  borderRadius: '5px',
  cursor: 'pointer',
  fontSize: '15px',
};

const helperStyle = {
  color: '#6b7280',
  fontSize: '13px',
  lineHeight: 1.5,
};

const noticeStyle = {
  padding: '10px',
  borderRadius: '5px',
  background: '#f0fdf4',
  color: '#166534',
  fontSize: '14px',
};

const errorStyle = {
  padding: '10px',
  borderRadius: '5px',
  background: '#fef2f2',
  color: '#991b1b',
  fontSize: '14px',
};

export default LoginPage;