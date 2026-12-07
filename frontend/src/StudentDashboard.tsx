import { useEffect, useMemo, useState } from 'react';
import api from './api/client';

interface Attempt {
  id: number;
  task: string;
  topic: string;
  is_correct: boolean;
  score: number;
  answer: unknown;
  created_at: string;
}

interface QuizAttempt {
  id: number;
  quiz: string;
  score_percent: number;
  passed: boolean;
  completed_at: string;
}

interface WeakTopic {
  topic_id: number;
  topic: string;
  attempts: number;
  errors: number;
  error_percent: number;
  recommendation: string;
}

interface StudentStats {
  total_tasks: number;
  completed_tasks: number;
  progress_percent: number;
  average_score: number;
  attempts_count: number;
  weak_topics: WeakTopic[];
  history: Attempt[];
  quiz_history: QuizAttempt[];
}

interface StudentDashboardProps {
  onLogout: () => void;
  onOpenMap: () => void;
}

interface TopicStats {
  topic: string;
  attempts: number;
  correct: number;
  errors: number;
}

type DashboardSection = 'overall' | 'topics' | 'tasks' | 'tests';

const sections: { id: DashboardSection; label: string }[] = [
  { id: 'overall', label: 'Общий прогресс' },
  { id: 'topics', label: 'Прогресс по темам' },
  { id: 'tasks', label: 'Статистика по заданиям' },
  { id: 'tests', label: 'Список тестов' },
];

function formatDate(value: string): string {
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('ru-RU');
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function StudentDashboard({
  onLogout,
  onOpenMap,
}: StudentDashboardProps) {
  const [stats, setStats] = useState<StudentStats | null>(null);
  const [error, setError] = useState('');
  const [activeSection, setActiveSection] =
    useState<DashboardSection>('overall');

  useEffect(() => {
    api.get<StudentStats>('/student/stats/')
      .then(response => setStats(response.data))
      .catch(() => {
        setError(
          'Не удалось загрузить статистику. Проверьте, что API /api/student/stats/ доступен.',
        );
      });
  }, []);

  const topicStats = useMemo<TopicStats[]>(() => {
    const topicMap = new Map<string, TopicStats>();

    for (const attempt of stats?.history ?? []) {
      const current = topicMap.get(attempt.topic) ?? {
        topic: attempt.topic,
        attempts: 0,
        correct: 0,
        errors: 0,
      };

      current.attempts += 1;

      if (attempt.is_correct) {
        current.correct += 1;
      } else {
        current.errors += 1;
      }

      topicMap.set(attempt.topic, current);
    }

    return Array.from(topicMap.values())
      .sort((a, b) => b.attempts - a.attempts);
  }, [stats]);

  const passedTests = useMemo(
    () =>
      (stats?.quiz_history ?? [])
        .filter(attempt => attempt.passed)
        .sort(
          (a, b) =>
            new Date(b.completed_at).getTime()
            - new Date(a.completed_at).getTime(),
        ),
    [stats],
  );

  const failedTests = useMemo(
    () =>
      (stats?.quiz_history ?? [])
        .filter(attempt => !attempt.passed)
        .sort(
          (a, b) =>
            new Date(b.completed_at).getTime()
            - new Date(a.completed_at).getTime(),
        ),
    [stats],
  );

  const progressPercent = clampPercent(stats?.progress_percent ?? 0);
  const totalTasks = Math.max(0, stats?.total_tasks ?? 0);
  const completedTasks = Math.max(0, stats?.completed_tasks ?? 0);
  const remainingTasks = Math.max(0, totalTasks - completedTasks);

  const taskChartTotal = completedTasks + remainingTasks;
  const completedTaskPercent = taskChartTotal > 0
    ? Math.round((completedTasks / taskChartTotal) * 100)
    : 0;
  const remainingTaskPercent = taskChartTotal > 0
    ? 100 - completedTaskPercent
    : 0;

  const correctAttempts = (stats?.history ?? [])
    .filter(attempt => attempt.is_correct).length;
  const incorrectAttempts = (stats?.history ?? [])
    .filter(attempt => !attempt.is_correct).length;

  const donutStyle = {
    ...donutChartStyle,
    background: `conic-gradient(#2563eb 0% ${progressPercent}%, #e5e7eb ${progressPercent}% 100%)`,
  };

  return (
    <main style={pageStyle}>
      <header style={headerStyle}>
        <h1 style={pageTitleStyle}>Кабинет студента</h1>

        <button
          type="button"
          onClick={onLogout}
          style={buttonStyle('#dc2626')}
        >
          Выйти
        </button>
      </header>

      <button
        type="button"
        onClick={onOpenMap}
        style={buttonStyle('#2563eb')}
      >
        Открыть карту знаний
      </button>

      {error && <p role="alert" style={errorStyle}>{error}</p>}
      {!stats && !error && <p>Загрузка статистики…</p>}

      {stats && (
        <>
          <nav style={navStyle} aria-label="Разделы статистики">
            {sections.map(section => {
              const active = activeSection === section.id;

              return (
                <button
                  key={section.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveSection(section.id)}
                  style={tabButtonStyle(active)}
                >
                  {section.label}
                </button>
              );
            })}
          </nav>

          {activeSection === 'overall' && (
            <section style={sectionStyle}>
              <h2 style={sectionTitleStyle}>Общий прогресс курса</h2>

              <div style={chartsGridStyle}>
                <article style={chartCardStyle}>
                  <h3 style={chartTitleStyle}>Освоение курса</h3>

                  <div style={donutLayoutStyle}>
                    <div
                      role="img"
                      aria-label={`Прогресс курса: ${progressPercent}%`}
                      style={donutStyle}
                    >
                      <div style={donutHoleStyle}>
                        <strong style={donutValueStyle}>
                          {progressPercent}%
                        </strong>
                        <span style={donutCaptionStyle}>пройдено</span>
                      </div>
                    </div>

                    <div style={chartLegendStyle}>
                      <LegendRow
                        color="#2563eb"
                        label="Прогресс курса"
                        value={`${progressPercent}%`}
                      />
                      <LegendRow
                        color="#e5e7eb"
                        label="Осталось"
                        value={`${100 - progressPercent}%`}
                      />
                    </div>
                  </div>
                </article>

                <article style={chartCardStyle}>
                  <h3 style={chartTitleStyle}>Выполнение заданий</h3>

                  <p style={chartDescriptionStyle}>
                    Пройденные задания относительно общего количества.
                  </p>

                  <div
                    role="img"
                    aria-label={`Пройдено заданий: ${completedTasks} из ${totalTasks}`}
                    style={taskChartTrackStyle}
                  >
                    <div
                      style={{
                        ...taskChartCompletedStyle,
                        width: `${completedTaskPercent}%`,
                      }}
                    />
                    <div
                      style={{
                        ...taskChartRemainingStyle,
                        width: `${remainingTaskPercent}%`,
                      }}
                    />
                  </div>

                  <div style={chartLegendStyle}>
                    <LegendRow
                      color="#16a34a"
                      label="Пройдено"
                      value={String(completedTasks)}
                    />
                    <LegendRow
                      color="#e5e7eb"
                      label="Осталось"
                      value={String(remainingTasks)}
                    />
                    <LegendRow
                      color="#64748b"
                      label="Всего заданий"
                      value={String(totalTasks)}
                    />
                  </div>
                </article>
              </div>

              <div style={cardsStyle}>
                <StatCard
                  title="Пройдено заданий"
                  value={`${completedTasks} / ${totalTasks}`}
                />
                <StatCard
                  title="Средний балл за попытку"
                  value={String(stats.average_score)}
                />
                <StatCard
                  title="Всего попыток заданий"
                  value={String(stats.attempts_count)}
                />
                <StatCard
                  title="Пройдено тестов"
                  value={String(passedTests.length)}
                />
                <StatCard
                  title="Не пройдено тестов"
                  value={String(failedTests.length)}
                />
              </div>
            </section>
          )}

          {activeSection === 'topics' && (
            <section style={sectionStyle}>
              <h2 style={sectionTitleStyle}>Прогресс по темам</h2>
              <p style={mutedTextStyle}>
                Диаграмма показывает долю правильных ответов среди попыток
                по каждой теме.
              </p>

              {topicStats.length === 0 ? (
                <p>Попыток по темам пока нет.</p>
              ) : (
                <div style={topicListStyle}>
                  {topicStats.map(topic => {
                    const accuracy = topic.attempts > 0
                      ? Math.round((topic.correct / topic.attempts) * 100)
                      : 0;

                    const recommendation = stats.weak_topics.find(
                      item => item.topic === topic.topic,
                    )?.recommendation;

                    return (
                      <article key={topic.topic} style={topicCardStyle}>
                        <div style={topicHeaderStyle}>
                          <h3 style={topicTitleStyle}>{topic.topic}</h3>
                          <strong>{accuracy}% правильных ответов</strong>
                        </div>

                        <div
                          style={progressTrackStyle}
                          role="progressbar"
                          aria-label={`Правильные ответы по теме ${topic.topic}`}
                          aria-valuenow={accuracy}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            style={{
                              ...progressBarStyle,
                              width: `${accuracy}%`,
                              background: accuracy >= 70
                                ? '#16a34a'
                                : '#f97316',
                            }}
                          />
                        </div>

                        <p style={topicDetailStyle}>
                          Попыток: {topic.attempts} · Верных: {topic.correct}
                          {' · '}Ошибок: {topic.errors}
                        </p>

                        {recommendation && (
                          <p style={recommendationStyle}>
                            Рекомендация: {recommendation}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {activeSection === 'tasks' && (
            <section style={sectionStyle}>
              <h2 style={sectionTitleStyle}>Статистика по заданиям</h2>

              <div style={cardsStyle}>
                <StatCard
                  title="Всего попыток"
                  value={String(stats.history.length)}
                />
                <StatCard
                  title="Правильных ответов"
                  value={String(correctAttempts)}
                />
                <StatCard
                  title="Ошибок"
                  value={String(incorrectAttempts)}
                />
              </div>

              <h3>История попыток</h3>

              {stats.history.length === 0 ? (
                <p>Попыток пока нет. Выполненные задания появятся здесь.</p>
              ) : (
                <div style={tableWrapperStyle}>
                  <table style={tableStyle}>
                    <thead>
                      <tr>
                        <th style={cellStyle}>Тема</th>
                        <th style={cellStyle}>Задание</th>
                        <th style={cellStyle}>Результат</th>
                        <th style={cellStyle}>Баллы</th>
                        <th style={cellStyle}>Дата</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.history.map(attempt => (
                        <tr key={attempt.id}>
                          <td style={cellStyle}>{attempt.topic}</td>
                          <td style={cellStyle}>{attempt.task}</td>
                          <td
                            style={{
                              ...cellStyle,
                              color: attempt.is_correct ? '#166534' : '#b91c1c',
                              fontWeight: 700,
                            }}
                          >
                            {attempt.is_correct ? 'Верно' : 'Неверно'}
                          </td>
                          <td style={cellStyle}>{attempt.score}</td>
                          <td style={cellStyle}>
                            {formatDate(attempt.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeSection === 'tests' && (
            <section style={sectionStyle}>
              <h2 style={sectionTitleStyle}>Список тестов</h2>

              <div style={cardsStyle}>
                <StatCard
                  title="Пройдено"
                  value={String(passedTests.length)}
                />
                <StatCard
                  title="Не пройдено"
                  value={String(failedTests.length)}
                />
                <StatCard
                  title="Всего попыток тестов"
                  value={String(stats.quiz_history.length)}
                />
              </div>

              {stats.quiz_history.length === 0 ? (
                <p>Попыток прохождения тестов пока нет.</p>
              ) : (
                <div style={tableWrapperStyle}>
                  <table style={tableStyle}>
                    <thead>
                      <tr>
                        <th style={cellStyle}>Тест</th>
                        <th style={cellStyle}>Результат</th>
                        <th style={cellStyle}>Статус</th>
                        <th style={cellStyle}>Дата прохождения</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.quiz_history
                        .slice()
                        .sort(
                          (a, b) =>
                            new Date(b.completed_at).getTime()
                            - new Date(a.completed_at).getTime(),
                        )
                        .map(attempt => (
                          <tr key={attempt.id}>
                            <td style={cellStyle}>{attempt.quiz}</td>
                            <td style={cellStyle}>
                              {attempt.score_percent}%
                            </td>
                            <td
                              style={{
                                ...cellStyle,
                                color: attempt.passed ? '#166534' : '#b91c1c',
                                fontWeight: 700,
                              }}
                            >
                              {attempt.passed ? 'Верный результат' : 'Неверный результат'}
                            </td>
                            <td style={cellStyle}>
                              {formatDate(attempt.completed_at)}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}

function StatCard({
  title,
  value,
}: {
  title: string;
  value: string;
}) {
  return (
    <article style={statCardStyle}>
      <div style={statLabelStyle}>{title}</div>
      <strong style={statValueStyle}>{value}</strong>
    </article>
  );
}

function LegendRow({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: string;
}) {
  return (
    <div style={legendRowStyle}>
      <span style={legendLabelStyle}>
        <i style={legendSwatch(color)} />
        {label}
      </span>
      <strong>{value}</strong>
    </div>
  );
}

const pageStyle = {
  maxWidth: '1100px',
  margin: '40px auto',
  padding: '20px',
  fontFamily: 'Arial, sans-serif',
  color: '#1f2937',
};

const headerStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '16px',
  marginBottom: '18px',
};

const pageTitleStyle = {
  margin: 0,
  color: '#2563eb',
};

const navStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: '8px',
  margin: '20px 0',
  paddingBottom: '14px',
  borderBottom: '1px solid #e5e7eb',
};

const tabButtonStyle = (active: boolean) => ({
  padding: '10px 14px',
  border: `1px solid ${active ? '#2563eb' : '#d1d5db'}`,
  borderRadius: '6px',
  background: active ? '#2563eb' : '#f9fafb',
  color: active ? '#fff' : '#374151',
  cursor: 'pointer',
  fontWeight: active ? 'bold' as const : 'normal' as const,
});

const buttonStyle = (background: string) => ({
  padding: '10px 16px',
  marginBottom: '16px',
  background,
  color: '#fff',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
});

const sectionStyle = {
  marginBottom: '32px',
  padding: '20px',
  border: '1px solid #e5e7eb',
  borderRadius: '10px',
  background: '#fff',
};

const sectionTitleStyle = {
  marginTop: 0,
  marginBottom: '18px',
  color: '#1f2937',
};

const chartsGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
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
  marginTop: 0,
  marginBottom: '16px',
  color: '#374151',
};

const chartDescriptionStyle = {
  color: '#6b7280',
  fontSize: '14px',
  lineHeight: 1.5,
};

const donutLayoutStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexWrap: 'wrap' as const,
  gap: '24px',
  padding: '8px 0',
};

const donutChartStyle = {
  width: '190px',
  height: '190px',
  flexShrink: 0,
  display: 'grid',
  placeItems: 'center',
  borderRadius: '50%',
};

const donutHoleStyle = {
  width: '118px',
  height: '118px',
  display: 'flex',
  flexDirection: 'column' as const,
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '50%',
  background: '#fff',
};

const donutValueStyle = {
  color: '#1f2937',
  fontSize: '30px',
};

const donutCaptionStyle = {
  color: '#6b7280',
  fontSize: '13px',
};

const chartLegendStyle = {
  display: 'grid',
  gap: '12px',
  minWidth: '150px',
};

const legendRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: '16px',
  color: '#374151',
  fontSize: '14px',
};

const legendLabelStyle = {
  whiteSpace: 'nowrap' as const,
};

const legendSwatch = (color: string) => ({
  display: 'inline-block',
  width: '12px',
  height: '12px',
  marginRight: '7px',
  borderRadius: '3px',
  background: color,
  verticalAlign: 'middle',
});

const taskChartTrackStyle = {
  display: 'flex',
  width: '100%',
  height: '24px',
  overflow: 'hidden',
  borderRadius: '6px',
  background: '#e5e7eb',
};

const taskChartCompletedStyle = {
  height: '100%',
  background: '#16a34a',
  transition: 'width 0.3s ease',
};

const taskChartRemainingStyle = {
  height: '100%',
  background: '#e5e7eb',
  transition: 'width 0.3s ease',
};

const cardsStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  gap: '16px',
  margin: '20px 0',
};

const statCardStyle = {
  padding: '18px',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
  background: '#f9fafb',
};

const statLabelStyle = {
  marginBottom: '8px',
  color: '#6b7280',
};

const statValueStyle = {
  color: '#1f2937',
  fontSize: '24px',
};

const topicListStyle = {
  display: 'grid',
  gap: '14px',
};

const topicCardStyle = {
  padding: '16px',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
  background: '#f9fafb',
};

const topicHeaderStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  flexWrap: 'wrap' as const,
  gap: '8px',
  marginBottom: '10px',
};

const topicTitleStyle = {
  margin: 0,
  color: '#374151',
};

const progressTrackStyle = {
  height: '18px',
  overflow: 'hidden',
  borderRadius: '9px',
  background: '#e5e7eb',
};

const progressBarStyle = {
  height: '100%',
  borderRadius: '9px',
  background: '#2563eb',
  transition: 'width 0.3s ease',
};

const topicDetailStyle = {
  marginBottom: 0,
  color: '#4b5563',
  fontSize: '14px',
};

const recommendationStyle = {
  marginBottom: 0,
  color: '#6b7280',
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
  padding: '12px',
  border: '1px solid #fca5a5',
  borderRadius: '8px',
  background: '#fef2f2',
  color: '#991b1b',
};

export default StudentDashboard;
