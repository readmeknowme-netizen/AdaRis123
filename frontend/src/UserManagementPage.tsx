import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import api from './api/client';

interface UserItem {
  id: number;
  username: string;
  email: string;
  role: string;
  is_active: boolean;
  last_login: string | null;
}

interface UserManagementPageProps {
  currentUserId: number | null;
  currentUsername: string;
  onBack: () => void;
}

type RoleFilter = 'all' | 'student' | 'teacher' | 'admin';
type StatusFilter = 'all' | 'active' | 'blocked';

function formatLastLogin(value: string | null): string {
  if (!value) {
    return 'Ещё не входил';
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ru-RU');
}

function UserManagementPage({
  currentUserId,
  currentUsername,
  onBack,
}: UserManagementPageProps) {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [selectedRoles, setSelectedRoles] = useState<Record<number, string>>({});
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('student');

  const [resetUser, setResetUser] = useState<UserItem | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');

  const [loading, setLoading] = useState(true);
  const [savingNewUser, setSavingNewUser] = useState(false);
  const [savingReset, setSavingReset] = useState(false);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadUsers = async () => {
    const response = await api.get<UserItem[]>('/teacher/users/');
    setUsers(response.data);
    setSelectedRoles(
      Object.fromEntries(response.data.map(user => [user.id, user.role])),
    );
  };

  useEffect(() => {
    loadUsers()
      .catch(() => setError('Не удалось загрузить список пользователей.'))
      .finally(() => setLoading(false));
  }, []);

  const summary = useMemo(
    () => ({
      total: users.length,
      students: users.filter(user => user.role === 'student').length,
      teachers: users.filter(user => user.role === 'teacher').length,
      admins: users.filter(user => user.role === 'admin').length,
      blocked: users.filter(user => !user.is_active).length,
    }),
    [users],
  );

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ru');

    return users.filter(user => {
      const matchesSearch =
        !query
        || user.username.toLocaleLowerCase('ru').includes(query)
        || (user.email || '').toLocaleLowerCase('ru').includes(query);

      const matchesRole =
        roleFilter === 'all' || user.role === roleFilter;

      const matchesStatus =
        statusFilter === 'all'
        || (statusFilter === 'active' && user.is_active)
        || (statusFilter === 'blocked' && !user.is_active);

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [users, search, roleFilter, statusFilter]);

  const isCurrentUser = (user: UserItem) => {
    const sameId = currentUserId !== null && user.id === currentUserId;
    const sameUsername =
      currentUsername.trim() !== ''
      && user.username.toLocaleLowerCase('ru')
        === currentUsername.trim().toLocaleLowerCase('ru');

    return sameId || sameUsername;
  };

  const getErrorDetail = (requestError: unknown): string => {
    if (
      typeof requestError === 'object'
      && requestError !== null
      && 'response' in requestError
    ) {
      const response = (
        requestError as {
          response?: { data?: { detail?: unknown } };
        }
      ).response;
      const detail = response?.data?.detail;

      if (Array.isArray(detail)) {
        return detail.join(' ');
      }

      if (typeof detail === 'string') {
        return detail;
      }
    }

    return '';
  };

  const createUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setSavingNewUser(true);

    try {
      await api.post('/teacher/users/create/', {
        username: newUsername.trim(),
        email: newEmail.trim(),
        password: newPassword,
        role: newRole,
      });

      setNewUsername('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('student');

      await loadUsers();
      setNotice('Новый аккаунт создан.');
    } catch (requestError: unknown) {
      setError(
        getErrorDetail(requestError)
        || 'Не удалось создать аккаунт. Проверьте данные и пароль.',
      );
    } finally {
      setSavingNewUser(false);
    }
  };

  const saveRole = async (user: UserItem) => {
    const role = selectedRoles[user.id];

    if (!role || role === user.role || isCurrentUser(user)) {
      return;
    }

    setBusyUserId(user.id);
    setError('');
    setNotice('');

    try {
      await api.patch(`/teacher/users/${user.id}/`, { role });
      await loadUsers();
      setNotice(`Роль пользователя ${user.username} обновлена.`);
    } catch {
      setError('Не удалось изменить роль пользователя.');
    } finally {
      setBusyUserId(null);
    }
  };

  const toggleActive = async (user: UserItem) => {
    if (isCurrentUser(user)) {
      return;
    }

    const action = user.is_active ? 'заблокировать' : 'разблокировать';

    if (!window.confirm(`Вы действительно хотите ${action} ${user.username}?`)) {
      return;
    }

    setBusyUserId(user.id);
    setError('');
    setNotice('');

    try {
      await api.patch(`/teacher/users/${user.id}/`, {
        is_active: !user.is_active,
      });
      await loadUsers();
      setNotice(
        user.is_active
          ? `Аккаунт ${user.username} заблокирован.`
          : `Аккаунт ${user.username} разблокирован.`,
      );
    } catch {
      setError('Не удалось изменить статус аккаунта.');
    } finally {
      setBusyUserId(null);
    }
  };

  const deleteUser = async (user: UserItem) => {
    if (isCurrentUser(user)) {
      setError('Нельзя удалить собственный аккаунт.');
      return;
    }

    const confirmed = window.confirm(
      `Безвозвратно удалить аккаунт ${user.username}?\n\n`
      + 'Результаты заданий и попытки тестов этого пользователя тоже '
      + 'будут удалены. Отменить это действие будет нельзя.',
    );

    if (!confirmed) {
      return;
    }

    setBusyUserId(user.id);
    setError('');
    setNotice('');

    try {
      await api.delete(`/teacher/users/${user.id}/`);
      await loadUsers();
      setNotice(`Аккаунт ${user.username} безвозвратно удалён.`);
    } catch (requestError: unknown) {
      setError(
        getErrorDetail(requestError)
        || 'Не удалось удалить аккаунт.',
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const openPasswordReset = (user: UserItem) => {
    setResetUser(user);
    setResetPassword('');
    setConfirmResetPassword('');
    setError('');
    setNotice('');
  };

  const closePasswordReset = () => {
    if (savingReset) {
      return;
    }

    setResetUser(null);
    setResetPassword('');
    setConfirmResetPassword('');
  };

  const submitPasswordReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!resetUser) {
      return;
    }

    setError('');
    setNotice('');

    if (resetPassword !== confirmResetPassword) {
      setError('Пароли не совпадают.');
      return;
    }

    setSavingReset(true);

    try {
      await api.post(`/teacher/users/${resetUser.id}/password/`, {
        password: resetPassword,
      });

      const username = resetUser.username;
      setResetUser(null);
      setResetPassword('');
      setConfirmResetPassword('');
      setNotice(`Пароль пользователя ${username} обновлён.`);
    } catch (requestError: unknown) {
      setError(
        getErrorDetail(requestError)
        || 'Не удалось сбросить пароль. Проверьте требования к паролю.',
      );
    } finally {
      setSavingReset(false);
    }
  };

  return (
    <main style={pageStyle}>
      <button type="button" onClick={onBack} style={buttonStyle('#6b7280')}>
        ← Назад в панель
      </button>

      <h1 style={{ color: '#2563eb' }}>Управление пользователями</h1>
      <p style={{ color: '#6b7280' }}>
        Создавайте аккаунты, ищите пользователей, меняйте роли и статус,
        сбрасывайте пароли или удаляйте аккаунты безвозвратно.
      </p>

      {notice && <p style={noticeStyle}>{notice}</p>}
      {error && <p role="alert" style={errorStyle}>{error}</p>}

      {!loading && (
        <section style={summaryGridStyle} aria-label="Сводка по пользователям">
          <SummaryCard label="Всего аккаунтов" value={summary.total} tone="#2563eb" />
          <SummaryCard label="Студенты" value={summary.students} tone="#0891b2" />
          <SummaryCard label="Преподаватели" value={summary.teachers} tone="#7c3aed" />
          <SummaryCard label="Администраторы" value={summary.admins} tone="#d97706" />
          <SummaryCard label="Заблокированы" value={summary.blocked} tone="#dc2626" />
        </section>
      )}

      {resetUser && (
        <section style={resetSectionStyle}>
          <h2 style={sectionTitleStyle}>
            Сброс пароля: {resetUser.username}
          </h2>

          <form onSubmit={submitPasswordReset} style={resetFormStyle}>
            <label style={labelStyle}>
              Новый пароль
              <input
                type="password"
                value={resetPassword}
                onChange={event => setResetPassword(event.target.value)}
                required
                autoComplete="new-password"
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              Повторите новый пароль
              <input
                type="password"
                value={confirmResetPassword}
                onChange={event => setConfirmResetPassword(event.target.value)}
                required
                autoComplete="new-password"
                style={inputStyle}
              />
            </label>

            <div style={buttonRowStyle}>
              <button
                type="submit"
                disabled={savingReset}
                style={buttonStyle('#2563eb')}
              >
                {savingReset ? 'Сохранение…' : 'Сохранить новый пароль'}
              </button>

              <button
                type="button"
                onClick={closePasswordReset}
                disabled={savingReset}
                style={buttonStyle('#6b7280')}
              >
                Отмена
              </button>
            </div>
          </form>
        </section>
      )}

      <section style={createSectionStyle}>
        <h2 style={sectionTitleStyle}>Создать аккаунт</h2>

        <form onSubmit={createUser} style={createFormStyle}>
          <label style={labelStyle}>
            Имя пользователя
            <input
              value={newUsername}
              onChange={event => setNewUsername(event.target.value)}
              required
              autoComplete="off"
              style={inputStyle}
              placeholder="Например, ivan"
            />
          </label>

          <label style={labelStyle}>
            Электронная почта
            <input
              type="email"
              value={newEmail}
              onChange={event => setNewEmail(event.target.value)}
              style={inputStyle}
              placeholder="Необязательно"
            />
          </label>

          <label style={labelStyle}>
            Пароль
            <input
              type="password"
              value={newPassword}
              onChange={event => setNewPassword(event.target.value)}
              required
              autoComplete="new-password"
              style={inputStyle}
            />
          </label>

          <label style={labelStyle}>
            Роль
            <select
              value={newRole}
              onChange={event => setNewRole(event.target.value)}
              style={inputStyle}
            >
              <option value="student">Студент</option>
              <option value="teacher">Преподаватель</option>
              <option value="admin">Администратор</option>
            </select>
          </label>

          <button
            type="submit"
            disabled={savingNewUser}
            style={buttonStyle('#2563eb')}
          >
            {savingNewUser ? 'Создание…' : 'Создать аккаунт'}
          </button>
        </form>
      </section>

      {!loading && users.length > 0 && (
        <section style={filtersStyle}>
          <label style={filterLabelStyle}>
            Поиск по имени или почте
            <input
              type="search"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Введите имя пользователя или email"
              style={inputStyle}
            />
          </label>

          <label style={filterLabelStyle}>
            Роль
            <select
              value={roleFilter}
              onChange={event => setRoleFilter(event.target.value as RoleFilter)}
              style={inputStyle}
            >
              <option value="all">Все роли</option>
              <option value="student">Студент</option>
              <option value="teacher">Преподаватель</option>
              <option value="admin">Администратор</option>
            </select>
          </label>

          <label style={filterLabelStyle}>
            Статус
            <select
              value={statusFilter}
              onChange={event =>
                setStatusFilter(event.target.value as StatusFilter)
              }
              style={inputStyle}
            >
              <option value="all">Любой статус</option>
              <option value="active">Активные</option>
              <option value="blocked">Заблокированные</option>
            </select>
          </label>
        </section>
      )}

      {loading && <p>Загрузка пользователей…</p>}

      {!loading && !error && users.length === 0 && (
        <p>Пользователей пока нет.</p>
      )}

      {!loading && users.length > 0 && (
        <>
          <p style={countStyle}>
            Показано: {filteredUsers.length} из {users.length}
          </p>

          {filteredUsers.length === 0 ? (
            <p>По выбранным условиям пользователи не найдены.</p>
          ) : (
            <div style={tableWrapStyle}>
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cellStyle}>Пользователь</th>
                    <th style={cellStyle}>Электронная почта</th>
                    <th style={cellStyle}>Последний вход</th>
                    <th style={cellStyle}>Роль</th>
                    <th style={cellStyle}>Статус</th>
                    <th style={cellStyle}>Действия</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredUsers.map(user => {
                    const isSelf = isCurrentUser(user);
                    const selectedRole = selectedRoles[user.id] || user.role;
                    const isBusy = busyUserId === user.id;

                    return (
                      <tr key={user.id}>
                        <td style={cellStyle}>
                          <strong>{user.username}</strong>
                          {isSelf && (
                            <div style={mutedStyle}>Это ваш аккаунт</div>
                          )}
                        </td>

                        <td style={cellStyle}>{user.email || '—'}</td>
                        <td style={cellStyle}>
                          {formatLastLogin(user.last_login)}
                        </td>

                        <td style={cellStyle}>
                          <div style={roleControlStyle}>
                            <select
                              value={selectedRole}
                              disabled={isSelf || isBusy}
                              onChange={event =>
                                setSelectedRoles(previous => ({
                                  ...previous,
                                  [user.id]: event.target.value,
                                }))
                              }
                              style={selectStyle}
                            >
                              <option value="student">Студент</option>
                              <option value="teacher">Преподаватель</option>
                              <option value="admin">Администратор</option>
                            </select>

                            {!isSelf && selectedRole !== user.role && (
                              <button
                                type="button"
                                onClick={() => void saveRole(user)}
                                disabled={isBusy}
                                style={buttonStyle('#2563eb')}
                              >
                                {isBusy ? 'Сохранение…' : 'Сохранить'}
                              </button>
                            )}
                          </div>
                        </td>

                        <td style={cellStyle}>
                          <span
                            style={{
                              ...statusStyle,
                              color: user.is_active ? '#166534' : '#991b1b',
                              background: user.is_active ? '#dcfce7' : '#fee2e2',
                            }}
                          >
                            {user.is_active ? 'Активен' : 'Заблокирован'}
                          </span>
                        </td>

                        <td style={cellStyle}>
                          <div style={actionButtonsStyle}>
                            <button
                              type="button"
                              onClick={() => openPasswordReset(user)}
                              disabled={isBusy}
                              style={buttonStyle('#7c3aed')}
                            >
                              Сбросить пароль
                            </button>

                            {isSelf ? (
                              <span style={mutedStyle}>
                                Свой аккаунт блокировать или удалять нельзя
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void toggleActive(user)}
                                  disabled={isBusy}
                                  style={buttonStyle(
                                    user.is_active ? '#dc2626' : '#16a34a',
                                  )}
                                >
                                  {isBusy
                                    ? 'Сохранение…'
                                    : user.is_active
                                      ? 'Заблокировать'
                                      : 'Разблокировать'}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => void deleteUser(user)}
                                  disabled={isBusy}
                                  style={buttonStyle('#991b1b')}
                                >
                                  {isBusy ? 'Удаление…' : 'Удалить навсегда'}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </main>
  );
}

function SummaryCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <article style={{ ...summaryCardStyle, borderTop: `4px solid ${tone}` }}>
      <span style={summaryLabelStyle}>{label}</span>
      <strong style={{ ...summaryValueStyle, color: tone }}>{value}</strong>
    </article>
  );
}

const pageStyle = {
  maxWidth: '1100px',
  margin: '35px auto',
  padding: '20px',
  fontFamily: 'Arial, sans-serif',
};

const summaryGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
  gap: '12px',
  margin: '22px 0',
};

const summaryCardStyle = {
  display: 'grid',
  gap: '10px',
  padding: '16px',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
  background: 'white',
};

const summaryLabelStyle = {
  color: '#6b7280',
  fontSize: '13px',
};

const summaryValueStyle = {
  fontSize: '28px',
};

const createSectionStyle = {
  margin: '24px 0',
  padding: '18px',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
  background: '#f9fafb',
};

const resetSectionStyle = {
  margin: '24px 0',
  padding: '18px',
  border: '1px solid #ddd6fe',
  borderRadius: '8px',
  background: '#f5f3ff',
};

const sectionTitleStyle = {
  marginTop: 0,
  color: '#1f2937',
};

const createFormStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
  alignItems: 'end',
  gap: '14px',
};

const resetFormStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  alignItems: 'end',
  gap: '14px',
};

const buttonRowStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: '8px',
};

const labelStyle = {
  display: 'grid',
  gap: '7px',
  color: '#374151',
  fontSize: '14px',
  fontWeight: 'bold' as const,
};

const filtersStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
  gap: '14px',
  margin: '22px 0',
  padding: '16px',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
  background: '#f9fafb',
};

const filterLabelStyle = {
  display: 'grid',
  gap: '7px',
  color: '#374151',
  fontSize: '14px',
  fontWeight: 'bold' as const,
};

const inputStyle = {
  width: '100%',
  padding: '9px',
  border: '1px solid #d1d5db',
  borderRadius: '6px',
  boxSizing: 'border-box' as const,
  background: 'white',
  font: 'inherit',
  fontWeight: 'normal' as const,
};

const countStyle = {
  color: '#6b7280',
  fontSize: '14px',
};

const tableWrapStyle = {
  width: '100%',
  overflowX: 'auto' as const,
  marginTop: '20px',
};

const tableStyle = {
  width: '100%',
  borderCollapse: 'collapse' as const,
  background: 'white',
};

const cellStyle = {
  padding: '12px',
  borderBottom: '1px solid #e5e7eb',
  textAlign: 'left' as const,
  verticalAlign: 'middle' as const,
};

const roleControlStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  alignItems: 'center',
  gap: '8px',
};

const actionButtonsStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  alignItems: 'center',
  gap: '8px',
};

const selectStyle = {
  padding: '8px',
  border: '1px solid #d1d5db',
  borderRadius: '6px',
  background: 'white',
};

const statusStyle = {
  display: 'inline-block',
  padding: '5px 9px',
  borderRadius: '999px',
  fontSize: '13px',
  fontWeight: 'bold' as const,
};

const mutedStyle = {
  marginTop: '4px',
  color: '#6b7280',
  fontSize: '12px',
};

const buttonStyle = (background: string) => ({
  padding: '9px 12px',
  background,
  color: 'white',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
});

const noticeStyle = {
  padding: '12px',
  borderRadius: '6px',
  background: '#f0fdf4',
  color: '#166534',
};

const errorStyle = {
  padding: '12px',
  borderRadius: '6px',
  background: '#fef2f2',
  color: '#991b1b',
};

export default UserManagementPage;
