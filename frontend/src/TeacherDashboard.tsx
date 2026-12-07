import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import api from './api/client';
import AdminBackupButton from './AdminBackupButton';

interface ResultItem {
  id: number;
  student: string;
  task_id: number;
  task: string;
  topic_id: number;
  topic: string;
  is_correct: boolean;
  score: number;
  created_at: string;
  user_answer?: Record<string, unknown>;
  screenshot_url?: string | null;
}

interface QuizResultItem {
  id: number;
  student_id: number;
  student: string;
  group_id: number | null;
  group_name: string | null;
  quiz_id: number;
  quiz: string;
  topic_id: number;
  topic: string;
  score_percent: number;
  passed: boolean;
  completed_at: string;
}

interface UserItem {
  id: number;
  username: string;
  email: string;
  role: string;
  is_active: boolean;
  last_login: string | null;
  group_id: number | null;
  group_name: string | null;
}

interface GroupItem {
  id: number;
  name: string;
  student_count: number;
}

interface TeacherDashboardProps {
  onLogout: () => void;
  onOpenMap: () => void;
  onOpenContent: () => void;
}

interface StudentReport {
  id: number;
  username: string;
  taskAttempts: number;
  taskErrors: number;
  quizAttempts: number;
  quizPassed: number;
  quizAverage: number;
}

interface TopicReport {
  id: number;
  name: string;
  attempts: number;
  errors: number;
  correctTasks: number;
}

interface ChartSeries {
  name: string;
  color: string;
  values: Array<number | null>;
}

interface LineChartProps {
  labels: string[];
  series: ChartSeries[];
  maxValue?: number;
  valueSuffix?: string;
  emptyText?: string;
}

type DashboardPage = 'reports' | 'groups' | 'users';

function TeacherDashboard({
  onLogout,
  onOpenMap,
  onOpenContent,
}: TeacherDashboardProps) {
  const [results, setResults] = useState<ResultItem[]>([]);
  const [quizResults, setQuizResults] = useState<QuizResultItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activePage, setActivePage] = useState<DashboardPage>('reports');

  const [selectedGroup, setSelectedGroup] = useState('all');
  const [selectedTopic, setSelectedTopic] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedProgressStudent, setSelectedProgressStudent] = useState('all');

  const [userSearch, setUserSearch] = useState('');
  const [userGroupFilter, setUserGroupFilter] = useState('all');

  const [newGroupName, setNewGroupName] = useState('');
  const [selectedStudent, setSelectedStudent] = useState('');
  const [assignmentGroup, setAssignmentGroup] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');

    try {
      const [
        resultsResponse,
        quizResultsResponse,
        usersResponse,
        groupsResponse,
      ] = await Promise.all([
        api.get<ResultItem[]>('/teacher/results/'),
        api.get<QuizResultItem[]>('/teacher/quiz-results/'),
        api.get<UserItem[]>('/teacher/users/'),
        api.get<GroupItem[]>('/teacher/groups/'),
      ]);

      setResults(resultsResponse.data);
      setQuizResults(quizResultsResponse.data);
      setUsers(usersResponse.data);
      setGroups(groupsResponse.data);
    } catch {
      setError(
        'Не удалось загрузить данные. Проверьте API преподавателя и перезапустите сервер.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const students = useMemo(
    () => users.filter(user => user.role === 'student'),
    [users],
  );

  const studentsById = useMemo(
    () => new Map(students.map(student => [student.id, student])),
    [students],
  );

  const studentsByUsername = useMemo(
    () => new Map(students.map(student => [student.username, student])),
    [students],
  );

  const filteredUsers = useMemo(() => {
    const search = userSearch.trim().toLocaleLowerCase('ru');

    return users.filter(user => {
      const matchesSearch =
        !search
        || user.username.toLocaleLowerCase('ru').includes(search)
        || user.email.toLocaleLowerCase('ru').includes(search);

      const matchesGroup =
        userGroupFilter === 'all'
        || (userGroupFilter === 'none' && user.group_id === null)
        || user.group_id === Number(userGroupFilter);

      return matchesSearch && matchesGroup;
    });
  }, [users, userSearch, userGroupFilter]);

  const matchesReportFilters = (
    groupId: number | null,
    topicId: number,
    dateValue: string,
  ) => {
    const date = dateValue.slice(0, 10);
    const matchesGroup =
      selectedGroup === 'all' || groupId === Number(selectedGroup);
    const matchesTopic =
      selectedTopic === 'all' || topicId === Number(selectedTopic);

    return (
      matchesGroup
      && matchesTopic
      && (!dateFrom || date >= dateFrom)
      && (!dateTo || date <= dateTo)
    );
  };

  // В отчёты включаются только результаты пользователей с ролью student.
  const filteredResults = useMemo(
    () =>
      results.filter(result => {
        const student = studentsByUsername.get(result.student);

        if (!student) return false;

        return matchesReportFilters(
          student.group_id,
          result.topic_id,
          result.created_at,
        );
      }),
    [
      results,
      studentsByUsername,
      selectedGroup,
      selectedTopic,
      dateFrom,
      dateTo,
    ],
  );

  const filteredQuizResults = useMemo(
    () =>
      quizResults.filter(result => {
        if (!studentsById.has(result.student_id)) return false;

        return matchesReportFilters(
          result.group_id,
          result.topic_id,
          result.completed_at,
        );
      }),
    [
      quizResults,
      studentsById,
      selectedGroup,
      selectedTopic,
      dateFrom,
      dateTo,
    ],
  );

  const studentReports = useMemo<StudentReport[]>(() => {
    const report = new Map<number, StudentReport>();

    for (const result of filteredResults) {
      const student = studentsByUsername.get(result.student);
      if (!student) continue;

      const current = report.get(student.id) ?? {
        id: student.id,
        username: student.username,
        taskAttempts: 0,
        taskErrors: 0,
        quizAttempts: 0,
        quizPassed: 0,
        quizAverage: 0,
      };

      current.taskAttempts += 1;
      if (!result.is_correct) current.taskErrors += 1;
      report.set(student.id, current);
    }

    for (const result of filteredQuizResults) {
      const student = studentsById.get(result.student_id);
      if (!student) continue;

      const current = report.get(student.id) ?? {
        id: student.id,
        username: student.username,
        taskAttempts: 0,
        taskErrors: 0,
        quizAttempts: 0,
        quizPassed: 0,
        quizAverage: 0,
      };

      current.quizAttempts += 1;
      if (result.passed) current.quizPassed += 1;
      current.quizAverage += result.score_percent;
      report.set(student.id, current);
    }

    return Array.from(report.values())
      .map(student => ({
        ...student,
        quizAverage: student.quizAttempts
          ? Number((student.quizAverage / student.quizAttempts).toFixed(2))
          : 0,
      }))
      .sort((a, b) => a.username.localeCompare(b.username, 'ru'));
  }, [
    filteredResults,
    filteredQuizResults,
    studentsById,
    studentsByUsername,
  ]);

  const topicReports = useMemo<TopicReport[]>(() => {
    const report = new Map<number, TopicReport>();

    for (const result of filteredResults) {
      const current = report.get(result.topic_id) ?? {
        id: result.topic_id,
        name: result.topic,
        attempts: 0,
        errors: 0,
        correctTasks: 0,
      };

      current.attempts += 1;
      if (result.is_correct) current.correctTasks += 1;
      else current.errors += 1;

      report.set(result.topic_id, current);
    }

    return Array.from(report.values()).sort(
      (a, b) => b.attempts - a.attempts,
    );
  }, [filteredResults]);

  const taskSummary = useMemo(() => {
    const attempts = filteredResults.length;
    const errors = filteredResults.filter(item => !item.is_correct).length;
    const correct = filteredResults.filter(item => item.is_correct).length;
    const totalScore = filteredResults.reduce(
      (total, item) => total + item.score,
      0,
    );

    return {
      attempts,
      errors,
      correct,
      average: attempts ? Number((totalScore / attempts).toFixed(2)) : 0,
    };
  }, [filteredResults]);

  const quizSummary = useMemo(() => {
    const attempts = filteredQuizResults.length;
    const passed = filteredQuizResults.filter(item => item.passed).length;
    const totalScore = filteredQuizResults.reduce(
      (total, item) => total + item.score_percent,
      0,
    );

    return {
      attempts,
      passed,
      average: attempts
        ? Number((totalScore / attempts).toFixed(2))
        : 0,
    };
  }, [filteredQuizResults]);

  const topicOptions = useMemo(() => {
    const map = new Map<number, string>();

    results.forEach(result => map.set(result.topic_id, result.topic));
    quizResults.forEach(result => map.set(result.topic_id, result.topic));

    return Array.from(map, ([id, name]) => ({ id, name })).sort(
      (a, b) => a.name.localeCompare(b.name, 'ru'),
    );
  }, [results, quizResults]);

  // Динамика накопительной доли правильных ответов по заданиям
  // и среднего результата тестов во времени.
  const progressChart = useMemo(() => {
    const selectedId =
      selectedProgressStudent === 'all'
        ? null
        : Number(selectedProgressStudent);

    const taskEvents = filteredResults
      .filter(result => {
        if (selectedId === null) return true;
        return studentsByUsername.get(result.student)?.id === selectedId;
      })
      .map(result => ({
        date: result.created_at.slice(0, 10),
        type: 'task' as const,
        value: result.is_correct ? 1 : 0,
      }));

    const quizEvents = filteredQuizResults
      .filter(result => selectedId === null || result.student_id === selectedId)
      .map(result => ({
        date: result.completed_at.slice(0, 10),
        type: 'quiz' as const,
        value: result.score_percent,
      }));

    const events = [...taskEvents, ...quizEvents].sort(
      (a, b) => a.date.localeCompare(b.date),
    );

    const labels = Array.from(new Set(events.map(event => event.date)));
    let taskCount = 0;
    let taskCorrectCount = 0;
    let quizCount = 0;
    let quizScoreTotal = 0;

    const taskProgress: Array<number | null> = [];
    const quizProgress: Array<number | null> = [];

    for (const date of labels) {
      for (const event of events.filter(item => item.date === date)) {
        if (event.type === 'task') {
          taskCount += 1;
          taskCorrectCount += event.value;
        } else {
          quizCount += 1;
          quizScoreTotal += event.value;
        }
      }

      taskProgress.push(
        taskCount ? (taskCorrectCount / taskCount) * 100 : null,
      );
      quizProgress.push(
        quizCount ? quizScoreTotal / quizCount : null,
      );
    }

    return {
      labels: labels.map(formatShortDate),
      series: [
        {
          name: 'Правильные ответы на задания',
          color: '#16a34a',
          values: taskProgress,
        },
        {
          name: 'Средний результат тестов',
          color: '#2563eb',
          values: quizProgress,
        },
      ],
    };
  }, [
    filteredResults,
    filteredQuizResults,
    selectedProgressStudent,
    studentsByUsername,
  ]);

  // Число активных студентов по дням: достаточно одного результата задания
  // или завершённого теста за день, чтобы считать студента активным.
  const activityChart = useMemo(() => {
    const activityByDate = new Map<string, Set<number>>();

    for (const result of filteredResults) {
      const student = studentsByUsername.get(result.student);
      if (!student) continue;

      const date = result.created_at.slice(0, 10);
      const activeStudents = activityByDate.get(date) ?? new Set<number>();
      activeStudents.add(student.id);
      activityByDate.set(date, activeStudents);
    }

    for (const result of filteredQuizResults) {
      if (!studentsById.has(result.student_id)) continue;

      const date = result.completed_at.slice(0, 10);
      const activeStudents = activityByDate.get(date) ?? new Set<number>();
      activeStudents.add(result.student_id);
      activityByDate.set(date, activeStudents);
    }

    const entries = Array.from(activityByDate.entries()).sort(
      ([dateA], [dateB]) => dateA.localeCompare(dateB),
    );

    return {
      labels: entries.map(([date]) => formatShortDate(date)),
      series: [
        {
          name: 'Активные студенты',
          color: '#7c3aed',
          values: entries.map(([, activeStudents]) => activeStudents.size),
        },
      ],
      maxValue: Math.max(1, ...entries.map(([, set]) => set.size)),
    };
  }, [filteredResults, filteredQuizResults, studentsById, studentsByUsername]);

  const quizTopicAverages = useMemo(() => {
    const topics = new Map<
      number,
      { name: string; total: number; count: number }
    >();

    for (const result of filteredQuizResults) {
      const current = topics.get(result.topic_id) ?? {
        name: result.topic,
        total: 0,
        count: 0,
      };

      current.total += result.score_percent;
      current.count += 1;
      topics.set(result.topic_id, current);
    }

    return Array.from(topics, ([id, item]) => ({
      id,
      name: item.name,
      average: item.count ? item.total / item.count : 0,
      attempts: item.count,
    })).sort((a, b) => b.average - a.average);
  }, [filteredQuizResults]);

  // Диапазоны используются для визуального распределения результатов тестов.
  const gradeDistribution = useMemo(() => {
    const buckets = [
      { name: '85–100%', color: '#16a34a', count: 0 },
      { name: '70–84%', color: '#2563eb', count: 0 },
      { name: '50–69%', color: '#f59e0b', count: 0 },
      { name: '0–49%', color: '#ef4444', count: 0 },
    ];

    for (const result of filteredQuizResults) {
      if (result.score_percent >= 85) buckets[0].count += 1;
      else if (result.score_percent >= 70) buckets[1].count += 1;
      else if (result.score_percent >= 50) buckets[2].count += 1;
      else buckets[3].count += 1;
    }

    return buckets;
  }, [filteredQuizResults]);

  const refreshGroupsAndUsers = async () => {
    const [groupsResponse, usersResponse] = await Promise.all([
      api.get<GroupItem[]>('/teacher/groups/'),
      api.get<UserItem[]>('/teacher/users/'),
    ]);

    setGroups(groupsResponse.data);
    setUsers(usersResponse.data);
  };

  const createGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');

    const name = newGroupName.trim();

    if (!name) {
      setError('Введите название группы.');
      return;
    }

    try {
      await api.post('/teacher/groups/', { name });
      setNewGroupName('');
      await refreshGroupsAndUsers();
      setNotice(`Группа «${name}» создана.`);
    } catch {
      setError(
        'Не удалось создать группу. Возможно, такое название уже занято.',
      );
    }
  };

  const saveGroupName = async (groupId: number) => {
    const name = editingGroupName.trim();

    if (!name) {
      setError('Введите новое название группы.');
      return;
    }

    setError('');
    setNotice('');

    try {
      await api.patch(`/teacher/groups/${groupId}/`, { name });
      setEditingGroupId(null);
      setEditingGroupName('');
      await refreshGroupsAndUsers();
      setNotice('Название группы изменено.');
    } catch {
      setError('Не удалось изменить группу. Проверьте название.');
    }
  };

  const deleteGroup = async (group: GroupItem) => {
    const confirmed = window.confirm(
      `Удалить группу «${group.name}»? Студенты останутся без группы.`,
    );

    if (!confirmed) return;

    setError('');
    setNotice('');

    try {
      await api.delete(`/teacher/groups/${group.id}/`);

      if (selectedGroup === String(group.id)) {
        setSelectedGroup('all');
      }

      if (assignmentGroup === String(group.id)) {
        setAssignmentGroup('');
      }

      await loadData();
      setNotice(`Группа «${group.name}» удалена.`);
    } catch {
      setError('Не удалось удалить группу.');
    }
  };

  const assignStudent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');

    if (!selectedStudent) {
      setError('Выберите студента.');
      return;
    }

    try {
      await api.post('/teacher/group-students/', {
        user_id: Number(selectedStudent),
        group_id: assignmentGroup || null,
      });

      await refreshGroupsAndUsers();
      setNotice('Группа студента обновлена.');
    } catch {
      setError('Не удалось назначить группу студенту.');
    }
  };

  const exportCsv = () => {
    const headers = [
      'Тип результата',
      'Студент',
      'Группа',
      'Тема',
      'Задание или тест',
      'Результат',
      'Балл',
      'Дата',
    ];

    const taskRows = filteredResults.map(result => {
      const student = studentsByUsername.get(result.student);

      return [
        'Задание',
        result.student,
        student?.group_name || 'Без группы',
        result.topic,
        result.task,
        result.is_correct ? 'Верно' : 'Неверно',
        String(result.score),
        new Date(result.created_at).toLocaleString('ru-RU'),
      ];
    });

    const quizRows = filteredQuizResults.map(result => [
      'Тест',
      result.student,
      result.group_name || 'Без группы',
      result.topic,
      result.quiz,
      result.passed ? 'Пройден' : 'Не пройден',
      `${result.score_percent}%`,
      new Date(result.completed_at).toLocaleString('ru-RU'),
    ]);

    const escapeCell = (value: string) =>
      `"${value.replaceAll('"', '""')}"`;

    const csv = [
      headers.map(escapeCell).join(';'),
      ...taskRows.map(row => row.map(escapeCell).join(';')),
      ...quizRows.map(row => row.map(escapeCell).join(';')),
    ].join('\r\n');

    const blob = new Blob(['\uFEFF', csv], {
      type: 'text/csv;charset=utf-8;',
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = 'otchet-prepodavatelya.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const roleLabel = (role: string) => {
    if (role === 'student') return 'Студент';
    if (role === 'teacher') return 'Преподаватель';
    if (role === 'admin') return 'Администратор';
    return role;
  };

  const gradeTotal = gradeDistribution.reduce(
    (total, bucket) => total + bucket.count,
    0,
  );

  return (
    <main style={pageStyle}>
      <header style={headerStyle}>
        <h1 style={{ color: '#2563eb' }}>Кабинет преподавателя</h1>
        <AdminBackupButton />
        <button onClick={onLogout} style={buttonStyle('#dc2626')}>
          Выйти
        </button>
      </header>

      <nav style={actionsStyle}>
        <button onClick={onOpenMap} style={buttonStyle('#2563eb')}>
          Открыть карту знаний
        </button>

        <button onClick={onOpenContent} style={buttonStyle('#7c3aed')}>
          Управление контентом
        </button>

        <button
          onClick={() => {
            setActivePage('groups');
            setError('');
            setNotice('');
          }}
          style={buttonStyle(
            activePage === 'groups' ? '#1d4ed8' : '#0891b2',
          )}
        >
          Управление группами
        </button>

        <button
          onClick={() => {
            setActivePage('users');
            setError('');
            setNotice('');
          }}
          style={buttonStyle(
            activePage === 'users' ? '#1d4ed8' : '#7c3aed',
          )}
        >
          Пользователи
        </button>

        <button
          onClick={() => {
            setActivePage('reports');
            setError('');
            setNotice('');
          }}
          style={buttonStyle(
            activePage === 'reports' ? '#1d4ed8' : '#64748b',
          )}
        >
          Отчёты
        </button>
      </nav>

      {loading && <p>Загрузка данных…</p>}
      {error && <p style={errorStyle}>{error}</p>}
      {notice && <p style={noticeStyle}>{notice}</p>}

      {!loading && activePage === 'users' && (
        <section style={sectionStyle}>
          <h2>Пользователи</h2>

          <div style={filtersStyle}>
            <label style={labelStyle}>
              Поиск по имени или email
              <input
                type="search"
                value={userSearch}
                onChange={event => setUserSearch(event.target.value)}
                placeholder="Введите имя пользователя или email"
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              Фильтр по группе
              <select
                value={userGroupFilter}
                onChange={event => setUserGroupFilter(event.target.value)}
                style={inputStyle}
              >
                <option value="all">Все группы</option>
                <option value="none">Без группы</option>
                {groups.map(group => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </label>

            <button
              onClick={() => {
                setUserSearch('');
                setUserGroupFilter('all');
              }}
              style={buttonStyle('#64748b')}
            >
              Сбросить фильтры
            </button>
          </div>

          <p>
            Найдено пользователей: <strong>{filteredUsers.length}</strong>
          </p>

          {filteredUsers.length === 0 ? (
            <p>Пользователи по выбранным фильтрам не найдены.</p>
          ) : (
            <div style={tableWrapperStyle}>
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cellStyle}>Имя пользователя</th>
                    <th style={cellStyle}>Email</th>
                    <th style={cellStyle}>Роль</th>
                    <th style={cellStyle}>Группа</th>
                    <th style={cellStyle}>Статус</th>
                    <th style={cellStyle}>Последний вход</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredUsers.map(user => (
                    <tr key={user.id}>
                      <td style={cellStyle}>{user.username}</td>
                      <td style={cellStyle}>{user.email || '—'}</td>
                      <td style={cellStyle}>{roleLabel(user.role)}</td>
                      <td style={cellStyle}>
                        {user.group_name || 'Без группы'}
                      </td>
                      <td
                        style={{
                          ...cellStyle,
                          color: user.is_active ? '#166534' : '#b91c1c',
                          fontWeight: 700,
                        }}
                      >
                        {user.is_active ? 'Активен' : 'Отключён'}
                      </td>
                      <td style={cellStyle}>
                        {user.last_login
                          ? new Date(user.last_login).toLocaleString('ru-RU')
                          : 'Ещё не входил'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {!loading && activePage === 'groups' && (
        <section style={sectionStyle}>
          <h2>Управление учебными группами</h2>

          <form onSubmit={createGroup} style={formStyle}>
            <label style={labelStyle}>
              Название новой группы
              <input
                value={newGroupName}
                onChange={event => setNewGroupName(event.target.value)}
                placeholder="Например, Группа 2"
                style={inputStyle}
              />
            </label>

            <button type="submit" style={buttonStyle('#059669')}>
              Создать группу
            </button>
          </form>

          <h3>Список групп</h3>

          {groups.length === 0 ? (
            <p>Групп пока нет.</p>
          ) : (
            <div style={tableWrapperStyle}>
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cellStyle}>Группа</th>
                    <th style={cellStyle}>Студентов</th>
                    <th style={cellStyle}>Действия</th>
                  </tr>
                </thead>

                <tbody>
                  {groups.map(group => (
                    <tr key={group.id}>
                      <td style={cellStyle}>
                        {editingGroupId === group.id ? (
                          <input
                            value={editingGroupName}
                            onChange={event =>
                              setEditingGroupName(event.target.value)
                            }
                            style={inputStyle}
                          />
                        ) : (
                          group.name
                        )}
                      </td>

                      <td style={cellStyle}>{group.student_count}</td>

                      <td style={cellStyle}>
                        {editingGroupId === group.id ? (
                          <div style={inlineActionsStyle}>
                            <button
                              onClick={() => saveGroupName(group.id)}
                              style={smallButtonStyle('#059669')}
                            >
                              Сохранить
                            </button>
                            <button
                              onClick={() => {
                                setEditingGroupId(null);
                                setEditingGroupName('');
                              }}
                              style={smallButtonStyle('#6b7280')}
                            >
                              Отмена
                            </button>
                          </div>
                        ) : (
                          <div style={inlineActionsStyle}>
                            <button
                              onClick={() => {
                                setEditingGroupId(group.id);
                                setEditingGroupName(group.name);
                                setError('');
                                setNotice('');
                              }}
                              style={smallButtonStyle('#2563eb')}
                            >
                              Изменить
                            </button>
                            <button
                              onClick={() => void deleteGroup(group)}
                              style={smallButtonStyle('#dc2626')}
                            >
                              Удалить
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 style={{ marginTop: '32px' }}>
            Назначить студента в группу
          </h3>

          <form onSubmit={assignStudent} style={formStyle}>
            <label style={labelStyle}>
              Студент
              <select
                value={selectedStudent}
                onChange={event => setSelectedStudent(event.target.value)}
                style={inputStyle}
              >
                <option value="">Выберите студента</option>
                {students.map(student => (
                  <option key={student.id} value={student.id}>
                    {student.username}
                  </option>
                ))}
              </select>
            </label>

            <label style={labelStyle}>
              Группа
              <select
                value={assignmentGroup}
                onChange={event => setAssignmentGroup(event.target.value)}
                style={inputStyle}
              >
                <option value="">Без группы</option>
                {groups.map(group => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </label>

            <button type="submit" style={buttonStyle('#2563eb')}>
              Сохранить назначение
            </button>
          </form>
        </section>
      )}

      {!loading && activePage === 'reports' && (
        <>
          <section style={sectionStyle}>
            <h2>Фильтры отчёта</h2>

            <div style={filtersStyle}>
              <label style={labelStyle}>
                Учебная группа
                <select
                  value={selectedGroup}
                  onChange={event => setSelectedGroup(event.target.value)}
                  style={inputStyle}
                >
                  <option value="all">Все группы</option>
                  {groups.map(group => (
                    <option key={group.id} value={group.id}>
                      {group.name} ({group.student_count})
                    </option>
                  ))}
                </select>
              </label>

              <label style={labelStyle}>
                Тема
                <select
                  value={selectedTopic}
                  onChange={event => setSelectedTopic(event.target.value)}
                  style={inputStyle}
                >
                  <option value="all">Все темы</option>
                  {topicOptions.map(topic => (
                    <option key={topic.id} value={topic.id}>
                      {topic.name}
                    </option>
                  ))}
                </select>
              </label>

              <label style={labelStyle}>
                С даты
                <input
                  type="date"
                  value={dateFrom}
                  onChange={event => setDateFrom(event.target.value)}
                  style={inputStyle}
                />
              </label>

              <label style={labelStyle}>
                По дату
                <input
                  type="date"
                  value={dateTo}
                  onChange={event => setDateTo(event.target.value)}
                  style={inputStyle}
                />
              </label>

              <button
                onClick={exportCsv}
                disabled={
                  filteredResults.length === 0
                  && filteredQuizResults.length === 0
                }
                style={buttonStyle('#059669')}
              >
                Скачать CSV
              </button>
            </div>
          </section>

          <section style={sectionStyle}>
            <h2>Сводка по заданиям и тестам</h2>

            <div style={cardsStyle}>
              <StatCard
                title="Попытки заданий"
                value={String(taskSummary.attempts)}
              />
              <StatCard
                title="Правильно выполнено заданий"
                value={String(taskSummary.correct)}
              />
              <StatCard
                title="Ошибки в заданиях"
                value={String(taskSummary.errors)}
              />
              <StatCard
                title="Средний балл за задание"
                value={String(taskSummary.average)}
              />
              <StatCard
                title="Завершённые тесты"
                value={String(quizSummary.attempts)}
              />
              <StatCard
                title="Тесты пройдены"
                value={`${quizSummary.passed} из ${quizSummary.attempts}`}
              />
              <StatCard
                title="Средний результат тестов"
                value={`${quizSummary.average}%`}
              />
            </div>
          </section>

          <section style={sectionStyle}>
            <h2>Графики прогресса и активности</h2>

            <label style={progressStudentFilterStyle}>
              Студент для графика прогресса
              <select
                value={selectedProgressStudent}
                onChange={event =>
                  setSelectedProgressStudent(event.target.value)
                }
                style={inputStyle}
              >
                <option value="all">Все студенты</option>
                {students.map(student => (
                  <option key={student.id} value={student.id}>
                    {student.username}
                  </option>
                ))}
              </select>
            </label>

            <div style={chartGridStyle}>
              <article style={chartCardStyle}>
                <h3 style={chartTitleStyle}>
                  Прогресс обучения во времени
                </h3>
                <p style={mutedTextStyle}>
                  Накопительный процент правильных ответов и средний
                  результат тестов.
                </p>
                <LineChart
                  labels={progressChart.labels}
                  series={progressChart.series}
                  maxValue={100}
                  valueSuffix="%"
                />
              </article>

              <article style={chartCardStyle}>
                <h3 style={chartTitleStyle}>Активность пользователей</h3>
                <p style={mutedTextStyle}>
                  Число студентов, выполнявших задания или проходивших тесты
                  за день.
                </p>
                <LineChart
                  labels={activityChart.labels}
                  series={activityChart.series}
                  maxValue={activityChart.maxValue}
                  valueSuffix=" студ."
                />
              </article>
            </div>
          </section>

          <section style={sectionStyle}>
            <h2>Средний результат тестов по темам</h2>

            {quizTopicAverages.length === 0 ? (
              <p>Нет результатов тестов по выбранным фильтрам.</p>
            ) : (
              <div style={barChartCardStyle}>
                {quizTopicAverages.map(topic => (
                  <div key={topic.id} style={barRowStyle}>
                    <div style={barLabelStyle}>
                      <span>{topic.name}</span>
                      <strong>{topic.average.toFixed(1)}%</strong>
                    </div>
                    <div style={barTrackStyle}>
                      <div
                        style={{
                          ...barFillStyle,
                          width: `${Math.max(0, Math.min(100, topic.average))}%`,
                        }}
                      />
                    </div>
                    <small style={mutedTextStyle}>
                      Тестов: {topic.attempts}
                    </small>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section style={sectionStyle}>
            <h2>Распределение результатов тестов</h2>
            <p style={mutedTextStyle}>
              Диапазоны диаграммы: 85–100%, 70–84%, 50–69% и 0–49%.
            </p>

            {gradeTotal === 0 ? (
              <p>Нет результатов тестов по выбранным фильтрам.</p>
            ) : (
              <div style={gradeChartCardStyle}>
                <div
                  role="img"
                  aria-label="Круговая диаграмма распределения результатов тестов"
                  style={{
                    ...gradePieStyle,
                    background: makeConicGradient(gradeDistribution),
                  }}
                >
                  <div style={gradePieHoleStyle}>
                    <strong style={gradePieTotalStyle}>{gradeTotal}</strong>
                    <span style={topicPieCaptionStyle}>тестов</span>
                  </div>
                </div>

                <div style={gradeLegendStyle}>
                  {gradeDistribution.map(bucket => {
                    const percent = gradeTotal
                      ? (bucket.count / gradeTotal) * 100
                      : 0;

                    return (
                      <div key={bucket.name} style={gradeLegendRowStyle}>
                        <span>
                          <i style={legendSwatch(bucket.color)} />
                          {bucket.name}
                        </span>
                        <strong>
                          {bucket.count} ({percent.toFixed(1)}%)
                        </strong>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <section style={sectionStyle}>
            <h2>Попытки и ошибки по темам</h2>
            <p style={mutedTextStyle}>
              Диаграммы показывают правильные и ошибочные попытки заданий
              студентов. Результаты преподавателей не учитываются.
            </p>

            {topicReports.length === 0 ? (
              <p>Для выбранных фильтров результатов пока нет.</p>
            ) : (
              <>
                <div style={legendStyle}>
                  <span>
                    <i style={legendSwatch('#16a34a')} />
                    Правильно выполнено
                  </span>
                  <span>
                    <i style={legendSwatch('#ef4444')} />
                    Ошибки
                  </span>
                </div>

                <div style={topicPieGridStyle}>
                  {topicReports.map(topic => {
                    const correctPercent = topic.attempts
                      ? (topic.correctTasks / topic.attempts) * 100
                      : 0;

                    return (
                      <article key={topic.id} style={topicPieCardStyle}>
                        <h3 style={topicPieTitleStyle}>{topic.name}</h3>

                        <div style={topicPieContentStyle}>
                          <div
                            role="img"
                            aria-label={`${topic.name}: ${topic.correctTasks} правильных и ${topic.errors} ошибочных попыток`}
                            style={{
                              ...topicPieStyle,
                              background: `conic-gradient(
                                #16a34a 0% ${correctPercent}%,
                                #ef4444 ${correctPercent}% 100%
                              )`,
                            }}
                          >
                            <div style={topicPieHoleStyle}>
                              <strong style={topicPieTotalStyle}>
                                {topic.attempts}
                              </strong>
                              <span style={topicPieCaptionStyle}>
                                попыток
                              </span>
                            </div>
                          </div>

                          <div style={topicPieLegendStyle}>
                            <div style={topicLegendRowStyle}>
                              <span>
                                <i style={legendSwatch('#16a34a')} />
                                Правильно
                              </span>
                              <strong>{topic.correctTasks}</strong>
                            </div>
                            <div style={topicLegendRowStyle}>
                              <span>
                                <i style={legendSwatch('#ef4444')} />
                                Ошибки
                              </span>
                              <strong>{topic.errors}</strong>
                            </div>
                            <div style={topicLegendRowStyle}>
                              <span>Всего попыток</span>
                              <strong>{topic.attempts}</strong>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          <section style={sectionStyle}>
            <h2>Результаты студентов</h2>

            {studentReports.length === 0 ? (
              <p>По выбранным фильтрам результатов студентов нет.</p>
            ) : (
              <div style={tableWrapperStyle}>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={cellStyle}>Студент</th>
                      <th style={cellStyle}>Попытки заданий</th>
                      <th style={cellStyle}>Ошибки заданий</th>
                      <th style={cellStyle}>Тесты завершены</th>
                      <th style={cellStyle}>Тесты пройдены</th>
                      <th style={cellStyle}>
                        Средний результат тестов
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentReports.map(student => (
                      <tr key={student.id}>
                        <td style={cellStyle}>{student.username}</td>
                        <td style={cellStyle}>{student.taskAttempts}</td>
                        <td style={cellStyle}>{student.taskErrors}</td>
                        <td style={cellStyle}>{student.quizAttempts}</td>
                        <td style={cellStyle}>{student.quizPassed}</td>
                        <td style={cellStyle}>{student.quizAverage}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section style={sectionStyle}>
            <h2>История прохождения тестов</h2>

            {filteredQuizResults.length === 0 ? (
              <p>По выбранным фильтрам завершённых тестов нет.</p>
            ) : (
              <div style={tableWrapperStyle}>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={cellStyle}>Студент</th>
                      <th style={cellStyle}>Группа</th>
                      <th style={cellStyle}>Тест</th>
                      <th style={cellStyle}>Тема</th>
                      <th style={cellStyle}>Результат</th>
                      <th style={cellStyle}>Итог</th>
                      <th style={cellStyle}>Дата завершения</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredQuizResults.map(result => (
                      <tr key={result.id}>
                        <td style={cellStyle}>{result.student}</td>
                        <td style={cellStyle}>
                          {result.group_name || 'Без группы'}
                        </td>
                        <td style={cellStyle}>{result.quiz}</td>
                        <td style={cellStyle}>{result.topic}</td>
                        <td style={cellStyle}>{result.score_percent}%</td>
                        <td
                          style={{
                            ...cellStyle,
                            color: result.passed ? '#166534' : '#b91c1c',
                            fontWeight: 700,
                          }}
                        >
                          {result.passed ? 'Пройден' : 'Не пройден'}
                        </td>
                        <td style={cellStyle}>
                          {new Date(result.completed_at).toLocaleString(
                            'ru-RU',
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function LineChart({
  labels,
  series,
  maxValue,
  valueSuffix = '',
  emptyText = 'Недостаточно данных для построения графика.',
}: LineChartProps) {
  if (!labels.length || !series.some(item => item.values.some(v => v !== null))) {
    return <p style={chartEmptyStyle}>{emptyText}</p>;
  }

  const width = 640;
  const height = 270;
  const left = 48;
  const right = 14;
  const top = 18;
  const bottom = 48;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;

  const calculatedMax = Math.max(
    1,
    maxValue ?? 0,
    ...series.flatMap(item =>
      item.values.filter((value): value is number => value !== null),
    ),
  );

  const xFor = (index: number) =>
    labels.length === 1
      ? left + plotWidth / 2
      : left + (index / (labels.length - 1)) * plotWidth;

  const yFor = (value: number) =>
    top + plotHeight - (value / calculatedMax) * plotHeight;

  const buildSegments = (values: Array<number | null>) => {
    const segments: string[][] = [];
    let current: string[] = [];

    values.forEach((value, index) => {
      if (value === null) {
        if (current.length) segments.push(current);
        current = [];
        return;
      }

      current.push(`${xFor(index)},${yFor(value)}`);
    });

    if (current.length) segments.push(current);
    return segments;
  };

  const tickCount = 4;
  const labelStep = Math.max(1, Math.ceil(labels.length / 5));

  return (
    <div style={lineChartWrapperStyle}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Линейный график"
        style={lineChartSvgStyle}
      >
        {Array.from({ length: tickCount + 1 }, (_, index) => {
          const value = (calculatedMax / tickCount) * index;
          const y = yFor(value);

          return (
            <g key={index}>
              <line
                x1={left}
                y1={y}
                x2={width - right}
                y2={y}
                stroke="#e5e7eb"
                strokeWidth="1"
              />
              <text
                x={left - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="#6b7280"
              >
                {Number.isInteger(value) ? value : value.toFixed(0)}
                {valueSuffix}
              </text>
            </g>
          );
        })}

        {labels.map((label, index) => {
          const isLast = index === labels.length - 1;
          const showLabel =
            index === 0
            || isLast
            || index % labelStep === 0;

          if (!showLabel) return null;

          return (
            <text
              key={`${label}-${index}`}
              x={xFor(index)}
              y={height - 15}
              textAnchor="middle"
              fontSize="10"
              fill="#6b7280"
            >
              {label}
            </text>
          );
        })}

        {series.map(item => (
          <g key={item.name}>
            {buildSegments(item.values).map((points, index) => (
              <polyline
                key={`${item.name}-${index}`}
                points={points.join(' ')}
                fill="none"
                stroke={item.color}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}

            {item.values.map((value, index) =>
              value === null ? null : (
                <circle
                  key={`${item.name}-point-${index}`}
                  cx={xFor(index)}
                  cy={yFor(value)}
                  r="3.5"
                  fill={item.color}
                >
                  <title>
                    {labels[index]}: {value.toFixed(1)}
                    {valueSuffix}
                  </title>
                </circle>
              ),
            )}
          </g>
        ))}
      </svg>

      <div style={chartLegendStyle}>
        {series.map(item => (
          <span key={item.name}>
            <i style={legendSwatch(item.color)} />
            {item.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function StatCard({ title, value }: { title: string; value: string }) {
  return (
    <div style={cardStyle}>
      <div style={{ color: '#6b7280', marginBottom: '8px' }}>{title}</div>
      <strong style={{ fontSize: '24px', color: '#1f2937' }}>{value}</strong>
    </div>
  );
}

function formatShortDate(date: string) {
  const [, month, day] = date.split('-');
  return `${day}.${month}`;
}

function makeConicGradient(
  buckets: Array<{ color: string; count: number }>,
) {
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);

  if (!total) return '#e5e7eb';

  let currentPercent = 0;
  const stops = buckets.map(bucket => {
    const start = currentPercent;
    currentPercent += (bucket.count / total) * 100;
    return `${bucket.color} ${start}% ${currentPercent}%`;
  });

  return `conic-gradient(${stops.join(', ')})`;
}

const pageStyle = {
  maxWidth: '1150px',
  margin: '40px auto',
  padding: '20px',
  fontFamily: 'Arial, sans-serif',
};

const headerStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '12px',
  flexWrap: 'wrap' as const,
};

const actionsStyle = {
  display: 'flex',
  gap: '10px',
  flexWrap: 'wrap' as const,
};

const sectionStyle = {
  marginTop: '28px',
  marginBottom: '32px',
};

const formStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  alignItems: 'end',
  gap: '12px',
  margin: '16px 0',
};

const filtersStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  alignItems: 'end',
  gap: '12px',
  margin: '16px 0',
};

const labelStyle = {
  display: 'grid',
  gap: '6px',
  color: '#374151',
  fontSize: '14px',
};

const progressStudentFilterStyle = {
  ...labelStyle,
  maxWidth: '360px',
  margin: '16px 0',
};

const inputStyle = {
  minWidth: '180px',
  padding: '9px',
  border: '1px solid #d1d5db',
  borderRadius: '6px',
  background: 'white',
};

const cardsStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
  gap: '16px',
};

const cardStyle = {
  padding: '18px',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
  background: '#f9fafb',
};

const buttonStyle = (background: string) => ({
  padding: '10px 16px',
  marginBottom: '16px',
  background,
  color: 'white',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
});

const smallButtonStyle = (background: string) => ({
  padding: '7px 10px',
  background,
  color: 'white',
  border: 'none',
  borderRadius: '5px',
  cursor: 'pointer',
});

const inlineActionsStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: '6px',
};

const chartGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
  gap: '16px',
};

const chartCardStyle = {
  minWidth: 0,
  padding: '18px',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
  background: '#fff',
};

const chartTitleStyle = {
  margin: '0 0 8px',
  color: '#1f2937',
};

const lineChartWrapperStyle = {
  width: '100%',
  overflowX: 'auto' as const,
};

const lineChartSvgStyle = {
  display: 'block',
  width: '100%',
  minWidth: '420px',
  height: 'auto',
};

const chartLegendStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: '12px',
  marginTop: '8px',
  color: '#4b5563',
  fontSize: '13px',
};

const chartEmptyStyle = {
  minHeight: '120px',
  display: 'grid',
  placeItems: 'center',
  color: '#6b7280',
  textAlign: 'center' as const,
};

const barChartCardStyle = {
  display: 'grid',
  gap: '18px',
  padding: '18px',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
  background: '#fff',
};

const barRowStyle = {
  display: 'grid',
  gap: '7px',
};

const barLabelStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: '12px',
  color: '#374151',
};

const barTrackStyle = {
  height: '16px',
  overflow: 'hidden',
  borderRadius: '999px',
  background: '#e5e7eb',
};

const barFillStyle = {
  height: '100%',
  borderRadius: '999px',
  background: '#2563eb',
  transition: 'width 0.3s ease',
};

const gradeChartCardStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexWrap: 'wrap' as const,
  gap: '28px',
  padding: '20px',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
  background: '#fff',
};

const gradePieStyle = {
  width: '180px',
  height: '180px',
  flexShrink: 0,
  display: 'grid',
  placeItems: 'center',
  borderRadius: '50%',
};

const gradePieHoleStyle = {
  width: '112px',
  height: '112px',
  display: 'flex',
  flexDirection: 'column' as const,
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '50%',
  background: '#fff',
};

const gradePieTotalStyle = {
  color: '#1f2937',
  fontSize: '30px',
};

const gradeLegendStyle = {
  display: 'grid',
  gap: '14px',
  minWidth: '200px',
};

const gradeLegendRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: '20px',
  color: '#374151',
};

const legendStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: '18px',
  marginBottom: '16px',
  color: '#4b5563',
  fontSize: '14px',
};

const legendSwatch = (color: string) => ({
  display: 'inline-block',
  width: '12px',
  height: '12px',
  marginRight: '6px',
  borderRadius: '3px',
  background: color,
  verticalAlign: 'middle',
});

const topicPieGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: '16px',
};

const topicPieCardStyle = {
  padding: '18px',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
  background: '#fff',
};

const topicPieTitleStyle = {
  margin: '0 0 16px',
  color: '#1f2937',
};

const topicPieContentStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexWrap: 'wrap' as const,
  gap: '20px',
};

const topicPieStyle = {
  width: '150px',
  height: '150px',
  flexShrink: 0,
  display: 'grid',
  placeItems: 'center',
  borderRadius: '50%',
};

const topicPieHoleStyle = {
  width: '92px',
  height: '92px',
  display: 'flex',
  flexDirection: 'column' as const,
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '50%',
  background: '#fff',
};

const topicPieTotalStyle = {
  color: '#1f2937',
  fontSize: '28px',
};

const topicPieCaptionStyle = {
  color: '#6b7280',
  fontSize: '12px',
};

const topicPieLegendStyle = {
  display: 'grid',
  gap: '12px',
  minWidth: '155px',
};

const topicLegendRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: '16px',
  color: '#374151',
  fontSize: '14px',
};

const mutedTextStyle = {
  color: '#6b7280',
  lineHeight: 1.5,
};

const tableWrapperStyle = {
  overflowX: 'auto' as const,
};

const tableStyle = {
  width: '100%',
  borderCollapse: 'collapse' as const,
};

const cellStyle = {
  padding: '10px',
  border: '1px solid #d1d5db',
  textAlign: 'left' as const,
  verticalAlign: 'top' as const,
};

const errorStyle = {
  color: '#b91c1c',
};

const noticeStyle = {
  color: '#166534',
};

export default TeacherDashboard;
