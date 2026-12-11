import { useEffect, useState } from 'react';
import LoginPage from './LoginPage';
import KnowledgeMap from './KnowledgeMap';
import TaskPage from './TaskPage';
import QuizPage from './QuizPage';
import FinalExamPage from './FinalExamPage';
import TeacherDashboard from './TeacherDashboard';
import StudentDashboard from './StudentDashboard';
import ContentManager from './ContentManager';
import GlossaryPage from './GlossaryPage';
import UserManagementPage from './UserManagementPage';
import AdminBackupButton from './AdminBackupButton';
import api from './api/client';

const roleNames: Record<string, string> = {
  student: 'Студент',
  teacher: 'Преподаватель',
  admin: 'Администратор',
};

function getHttpStatus(error: unknown): number | undefined {
  if (
    typeof error === 'object'
    && error !== null
    && 'response' in error
  ) {
    return (
      error as {
        response?: { status?: number };
      }
    ).response?.status;
  }

  return undefined;
}

function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(
    () => Boolean(localStorage.getItem('access_token')),
  );
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [selectedQuizId, setSelectedQuizId] = useState<number | null>(null);
  const [showFinalExam, setShowFinalExam] = useState(false);
  const [role, setRole] = useState('');
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const [currentUsername, setCurrentUsername] = useState('');
  const [showKnowledgeMap, setShowKnowledgeMap] = useState(false);
  const [showContentManager, setShowContentManager] = useState(false);
  const [showGlossary, setShowGlossary] = useState(false);
  const [showUserManagement, setShowUserManagement] = useState(false);

  const [maintenanceBlocked, setMaintenanceBlocked] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');

  useEffect(() => {
    let cancelled = false;

    if (!isLoggedIn) {
      setRole('');
      setCurrentUserId(null);
      setCurrentUsername('');
      setMaintenanceBlocked(false);
      setProfileLoading(false);
      setProfileError('');

      return () => {
        cancelled = true;
      };
    }

    const loadProfile = async () => {
      setProfileLoading(true);
      setProfileError('');
      setMaintenanceBlocked(false);

      let isMaintenanceEnabled = false;

      try {
        const statusResponse = await api.get('/system/status/');
        isMaintenanceEnabled = Boolean(
          statusResponse.data.maintenance_mode,
        );
      } catch (error) {
        if (cancelled) return;

        if (getHttpStatus(error) === 503) {
          setMaintenanceBlocked(true);
          setProfileLoading(false);
          return;
        }

        console.error('Не удалось проверить режим обслуживания:', error);
      }

      try {
        const response = await api.get('/me/');

        if (cancelled) return;

        setRole(response.data.role);
        setCurrentUserId(response.data.id);
        setCurrentUsername(response.data.username || '');
      } catch (error) {
        if (cancelled) return;

        if (isMaintenanceEnabled && getHttpStatus(error) === 503) {
          setMaintenanceBlocked(true);
          setRole('');
          setCurrentUserId(null);
          setCurrentUsername('');
        } else {
          console.error('Не удалось загрузить профиль:', error);
          setProfileError(
            'Не удалось загрузить профиль. Проверьте соединение с сервером '
            + 'и обновите страницу.',
          );
        }
      } finally {
        if (!cancelled) {
          setProfileLoading(false);
        }
      }
    };

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, [isLoggedIn]);

  const logout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    setIsLoggedIn(false);
    setRole('');
    setCurrentUserId(null);
    setCurrentUsername('');
    setSelectedTaskId(null);
    setSelectedQuizId(null);
    setShowFinalExam(false);
    setShowKnowledgeMap(false);
    setShowContentManager(false);
    setShowGlossary(false);
    setShowUserManagement(false);
    setMaintenanceBlocked(false);
  };

  const selectTask = (taskId: number) => {
    if (role === 'teacher') return;
    setSelectedTaskId(taskId);
  };

  const selectQuiz = (quizId: number) => {
    if (role === 'teacher') return;
    setSelectedQuizId(quizId);
  };

  if (!isLoggedIn) {
    return <LoginPage onSuccess={() => setIsLoggedIn(true)} />;
  }

  if (profileLoading) {
    return (
      <main style={messagePageStyle}>
        <h1 style={{ color: '#2563eb' }}>Загрузка…</h1>
        <p>Проверяем доступ к платформе.</p>
      </main>
    );
  }

  if (maintenanceBlocked) {
    return (
      <main style={messagePageStyle}>
        <div style={maintenanceIconStyle}>🔧</div>
        <h1 style={{ color: '#b45309' }}>Техническое обслуживание</h1>
        <p>
          Платформа временно недоступна для обучающихся и преподавателей.
          Пожалуйста, зайдите позже.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={buttonStyle('#2563eb')}
        >
          Проверить снова
        </button>
        <button
          type="button"
          onClick={logout}
          style={secondaryButtonStyle}
        >
          Выйти
        </button>
      </main>
    );
  }

  if (profileError) {
    return (
      <main style={messagePageStyle}>
        <h1 style={{ color: '#b91c1c' }}>Не удалось открыть кабинет</h1>
        <p>{profileError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={buttonStyle('#2563eb')}
        >
          Обновить страницу
        </button>
        <button
          type="button"
          onClick={logout}
          style={secondaryButtonStyle}
        >
          Выйти
        </button>
      </main>
    );
  }

  const roleBanner = (
    <div style={roleBannerStyle}>
      <button
        type="button"
        onClick={() => {
          setShowGlossary(true);
          setShowUserManagement(false);
        }}
        style={glossaryButtonStyle}
      >
        Глоссарий
      </button>

      {role === 'student' && (
        <button
          type="button"
          onClick={() => {
            setShowFinalExam(true);
            setShowGlossary(false);
          }}
          style={examButtonStyle}
        >
          Итоговый экзамен
        </button>
      )}

      <span>
        Ваша роль: <strong>{roleNames[role] || 'Загрузка…'}</strong>
      </span>
    </div>
  );

  if (showUserManagement && role === 'admin') {
    return (
      <>
        {roleBanner}
        <UserManagementPage
          currentUserId={currentUserId}
          currentUsername={currentUsername}
          onBack={() => {
            setShowUserManagement(false);
            setShowGlossary(false);
            setShowKnowledgeMap(false);
            setShowContentManager(false);
          }}
        />
      </>
    );
  }

  if (showGlossary) {
    return (
      <>
        {roleBanner}
        <GlossaryPage
          onBack={() => setShowGlossary(false)}
          canManage={role === 'teacher' || role === 'admin'}
        />
      </>
    );
  }

  if (showFinalExam && role === 'student') {
    return (
      <>
        {roleBanner}
        <FinalExamPage onBack={() => setShowFinalExam(false)} />
      </>
    );
  }

  // Преподаватель не должен попасть на страницу прохождения теста.
  if (selectedQuizId !== null && role !== 'teacher') {
    return (
      <>
        {roleBanner}
        <QuizPage
          quizId={selectedQuizId}
          onBack={() => setSelectedQuizId(null)}
        />
      </>
    );
  }

  if (role === 'teacher' && showContentManager) {
    return (
      <>
        {roleBanner}
        <ContentManager
          onBack={() => {
            setShowContentManager(false);
            setShowKnowledgeMap(false);
          }}
        />
      </>
    );
  }

  if (role === 'student' && !showKnowledgeMap) {
    return (
      <>
        {roleBanner}
        <StudentDashboard
          onLogout={logout}
          onOpenMap={() => setShowKnowledgeMap(true)}
        />
      </>
    );
  }

  if (role === 'teacher' && !showKnowledgeMap) {
    return (
      <>
        {roleBanner}
        <TeacherDashboard
          onLogout={logout}
          onOpenMap={() => setShowKnowledgeMap(true)}
          onOpenContent={() => setShowContentManager(true)}
        />
      </>
    );
  }

  if (role === 'admin' && !showKnowledgeMap) {
    return (
      <>
        {roleBanner}
        <main style={adminPageStyle}>
          <div style={adminHeaderStyle}>
            <h1 style={{ color: '#2563eb' }}>Панель администратора</h1>

            <div style={adminHeaderActionsStyle}>
              <AdminBackupButton />

              <button
                type="button"
                onClick={logout}
                style={buttonStyle('#dc2626')}
              >
                Выйти
              </button>
            </div>
          </div>

          <p>Выберите раздел для работы с учебной платформой.</p>

          <div style={adminCardsStyle}>
            <a href="http://127.0.0.1:8000/admin/" style={cardStyle}>
              <strong>Управление платформой</strong>
              <span>
                Модули, темы, задания, результаты и пользователи
              </span>
            </a>

            <button
              type="button"
              onClick={() => setShowUserManagement(true)}
              style={cardButtonStyle}
            >
              <strong>Управление пользователями</strong>
              <span>
                Изменить роли и заблокировать или разблокировать аккаунты
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowKnowledgeMap(true)}
              style={cardButtonStyle}
            >
              <strong>Карта знаний</strong>
              <span>Открыть учебные модули и задания</span>
            </button>
          </div>
        </main>
      </>
    );
  }

  if (
    (role === 'student' || role === 'teacher' || role === 'admin')
    && showKnowledgeMap
  ) {
    return (
      <>
        {roleBanner}

        {selectedTaskId === null && (
          <div style={mapBackStyle}>
            <button
              type="button"
              onClick={() => setShowKnowledgeMap(false)}
              style={buttonStyle('#6b7280')}
            >
              ← Назад в кабинет
            </button>
          </div>
        )}

        {/*
          KnowledgeMap не размонтируется при открытии задания.
          Поэтому его выбранный модуль, тема и раздел со списком заданий
          сохраняются, а после закрытия TaskPage снова становятся видимыми.
        */}
        <div
          style={{
            display: selectedTaskId === null ? 'block' : 'none',
          }}
        >
          <KnowledgeMap
            role={role}
            onLogout={logout}
            onSelectTask={selectTask}
            onSelectQuiz={selectQuiz}
          />
        </div>

        {selectedTaskId !== null && role !== 'teacher' && (
          <TaskPage
            taskId={selectedTaskId}
            onBack={() => setSelectedTaskId(null)}
          />
        )}
      </>
    );
  }

  return (
    <>
      {roleBanner}
      <p style={{ padding: '20px' }}>Загрузка профиля…</p>
    </>
  );
}

const roleBannerStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '12px',
  flexWrap: 'wrap' as const,
  padding: '10px 20px',
  background: '#eff6ff',
  color: '#1d4ed8',
  fontFamily: 'Arial, sans-serif',
};

const glossaryButtonStyle = {
  padding: '7px 12px',
  background: '#2563eb',
  color: 'white',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
};

const examButtonStyle = {
  padding: '7px 12px',
  background: '#047857',
  color: 'white',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
};

const buttonStyle = (background: string) => ({
  padding: '10px 16px',
  background,
  color: 'white',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
});

const secondaryButtonStyle = {
  padding: '10px 16px',
  background: '#6b7280',
  color: 'white',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
};

const messagePageStyle = {
  maxWidth: '560px',
  margin: '100px auto',
  padding: '30px',
  textAlign: 'center' as const,
  fontFamily: 'Arial, sans-serif',
  color: '#374151',
  border: '1px solid #e5e7eb',
  borderRadius: '10px',
  background: 'white',
  boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
};

const maintenanceIconStyle = {
  fontSize: '48px',
};

const adminPageStyle = {
  maxWidth: '900px',
  margin: '50px auto',
  padding: '24px',
  fontFamily: 'Arial, sans-serif',
};

const adminHeaderStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '16px',
};

const adminHeaderActionsStyle = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap' as const,
  gap: '12px',
};

const adminCardsStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: '16px',
  marginTop: '24px',
};

const mapBackStyle = {
  maxWidth: '800px',
  margin: '20px auto',
};

const cardStyle = {
  display: 'flex',
  flexDirection: 'column' as const,
  gap: '10px',
  padding: '20px',
  background: 'white',
  color: '#1f2937',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
  textDecoration: 'none',
  font: 'inherit',
};

const cardButtonStyle = {
  ...cardStyle,
  textAlign: 'left' as const,
  cursor: 'pointer',
};

export default App;
