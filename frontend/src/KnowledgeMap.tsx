import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import api from './api/client';

interface TopicProgress {
  topic_id: number;
  title: string;
  is_available: boolean;
  is_locked: boolean;
  lock_threshold: number;
  total: number;
  done: number;
  progress: number;
  opens_at: string | null;
  deadline_at: string | null;
}

interface ModuleProgress {
  id: number;
  title: string;
  description?: string;
  order?: number;
  is_locked?: boolean;
  is_completed?: boolean;
  progress?: number;
  topics: TopicProgress[];
}

interface ModuleRecord {
  id: number;
  title: string;
  description?: string;
  order?: number;
}

interface TopicItem {
  id: number;
  module: number;
  title: string;
  content_html: string;
  order: number;
  is_available: boolean;
  opens_at: string | null;
  deadline_at: string | null;
}

interface TaskItem {
  id: number;
  topic: number;
  type: string;
  question_text: string;
  points: number;
}

interface QuizItem {
  id: number;
  topic: number;
  title: string;
  question_count: number;
  time_limit_minutes: number;
  pass_percent: number;
}

interface KnowledgeMapProps {
  role: string;
  onLogout: () => void;
  onSelectTask: (taskId: number) => void;
  onSelectQuiz: (quizId: number) => void;
}

interface ModuleCardData extends ModuleRecord {
  topics: TopicProgress[];
  is_locked: boolean;
  is_completed: boolean;
  progress: number;
}

type ActivitySection =
  | 'tasks'
  | 'calculations'
  | 'schemes'
  | 'emulations';

type TopicSection = 'lecture' | 'quizzes' | ActivitySection;

function formatDate(value: string | null): string {
  if (!value) return '';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  return date.toLocaleString('ru-RU', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function clampPercent(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function prepareTopicContent(content: string): string {
  const text = content.trim();
  if (!text) return '';

  const containsHtml = /<\/?[a-z][^>]*>/i.test(text);
  let html = text;

  if (!containsHtml) {
    html = text
      .replace(/\r\n?/g, '\n')
      .split(/\n[ \t]*\n+/)
      .map(block => block.trim())
      .filter(Boolean)
      .map(block => {
        const lines = block.split('\n').map(escapeHtml);
        return `<p>${lines.join('<br>')}</p>`;
      })
      .join('');
  }

  const allowedTags = [
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li', 'blockquote',
    'table', 'thead', 'tbody', 'tr', 'th', 'td', 'caption',
    'figure', 'figcaption', 'img', 'a', 'code', 'pre',
    'hr', 'span', 'div',
  ];

  const allowedAttr = [
    'href', 'src', 'alt', 'title', 'style',
    'colspan', 'rowspan', 'target', 'rel',
  ];

  const cleanHtml = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: allowedAttr,
  });

  const parsed = new DOMParser().parseFromString(cleanHtml, 'text/html');

  parsed.querySelectorAll<HTMLParagraphElement>('p').forEach(paragraph => {
    paragraph.style.margin = '0 0 16px';
    paragraph.style.textIndent = '1.5em';
    paragraph.style.lineHeight = '1.8';
    paragraph.style.whiteSpace = 'pre-wrap';
  });

  parsed
    .querySelectorAll<HTMLHeadingElement>('h1, h2, h3, h4, h5, h6')
    .forEach(heading => {
      heading.style.margin = '24px 0 12px';
      heading.style.lineHeight = '1.4';
      heading.style.whiteSpace = 'pre-wrap';
    });

  parsed.querySelectorAll<HTMLLIElement>('li').forEach(item => {
    item.style.marginBottom = '6px';
    item.style.lineHeight = '1.7';
  });

  parsed.querySelectorAll<HTMLImageElement>('img').forEach(image => {
    image.style.maxWidth = '100%';
    image.style.maxHeight = '420px';
    image.style.width = 'auto';
    image.style.height = 'auto';
    image.style.objectFit = 'contain';
    image.style.display = 'block';
    image.style.margin = '12px auto';
  });

  parsed.querySelectorAll<HTMLTableElement>('table').forEach(table => {
    table.style.borderCollapse = 'collapse';
    table.style.width = '100%';
    table.style.margin = '14px 0';
    table.style.fontSize = '14px';
  });

  parsed.querySelectorAll<HTMLTableCellElement>('th').forEach(cell => {
    cell.style.border = '1px solid #d1d5db';
    cell.style.backgroundColor = '#e5e7eb';
    cell.style.padding = '8px';
    cell.style.textAlign = 'left';
    cell.style.verticalAlign = 'top';
  });

  parsed.querySelectorAll<HTMLTableCellElement>('td').forEach(cell => {
    cell.style.border = '1px solid #d1d5db';
    cell.style.padding = '8px';
    cell.style.textAlign = 'left';
    cell.style.verticalAlign = 'top';
  });

  parsed.querySelectorAll<HTMLAnchorElement>('a').forEach(link => {
    link.style.color = '#2563eb';
    link.setAttribute('rel', 'noopener noreferrer');
  });

  return DOMPurify.sanitize(parsed.body.innerHTML, {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: allowedAttr,
  });
}

function getFallbackModuleCompletion(
  progress: ModuleProgress | undefined,
): boolean {
  if (!progress || !Array.isArray(progress.topics)) return false;

  const assessedTopics = progress.topics.filter(topic => topic.total > 0);

  return (
    assessedTopics.length > 0
    && assessedTopics.every(topic => topic.progress >= 70)
  );
}

function normalizeTaskType(type: string): string {
  return type
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .replace(/[\s_-]+/g, '');
}

function getTaskSection(type: string): ActivitySection {
  const normalized = normalizeTaskType(type);

  if (
    normalized.includes('calculation')
    || normalized.includes('расчет')
    || normalized.includes('расчетная')
    || normalized.includes('расчетнаязадача')
  ) {
    return 'calculations';
  }

  if (
    normalized.includes('scheme')
    || normalized.includes('схем')
    || normalized.includes('interactive')
    || normalized.includes('интерактив')
  ) {
    return 'schemes';
  }

  if (
    normalized.includes('emulation')
    || normalized.includes('эмуляц')
    || normalized.includes('simulator')
    || normalized.includes('симуляц')
  ) {
    return 'emulations';
  }

  return 'tasks';
}

function isTestTask(type: string): boolean {
  const normalized = normalizeTaskType(type);

  return (
    normalized === 'test'
    || normalized === 'quiz'
    || normalized.includes('тест')
  );
}

const activityTitles: Record<ActivitySection, string> = {
  tasks: 'Задания',
  calculations: 'Расчётные задачи',
  schemes: 'Интерактивные схемы',
  emulations: 'Эмуляции',
};

function KnowledgeMap({
  role,
  onLogout,
  onSelectTask,
  onSelectQuiz,
}: KnowledgeMapProps) {
  const normalizedRole = role.toLocaleLowerCase('ru-RU');
  const isTeacher = normalizedRole === 'teacher';
  const isStaff = [
    'teacher',
    'admin',
    'administrator',
  ].includes(normalizedRole);
  const showProgress = !isStaff;

  const [modules, setModules] = useState<ModuleCardData[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState<number | null>(null);
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState<number | null>(null);
  const [selectedTopicSection, setSelectedTopicSection] =
    useState<TopicSection | null>(null);
  const [loadingMap, setLoadingMap] = useState(true);
  const [loadingModule, setLoadingModule] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const selectedModuleIdRef = useRef<number | null>(null);
  const modulesRef = useRef<ModuleCardData[]>([]);
  const moduleRequestIdRef = useRef(0);
  const mapRequestIdRef = useRef(0);
  const refreshInProgressRef = useRef(false);
  const lastAutoRefreshRef = useRef(0);

  selectedModuleIdRef.current = selectedModuleId;
  modulesRef.current = modules;

  const loadModuleContent = useCallback(async (moduleId: number) => {
    const requestId = ++moduleRequestIdRef.current;
    const requestConfig = {
      params: { _refresh: Date.now() },
    };

    setLoadingModule(true);

    try {
      const [topicsResponse, quizzesResponse] = await Promise.all([
        api.get<TopicItem[]>(`/topics/?module=${moduleId}`, requestConfig),
        api.get<QuizItem[]>('/quizzes/', requestConfig),
      ]);

      if (requestId !== moduleRequestIdRef.current) return;

      const moduleTopics = topicsResponse.data
        .filter(topic => Number(topic.module) === Number(moduleId))
        .sort(
          (first, second) =>
            first.order - second.order || first.id - second.id,
        );

      setTopics(moduleTopics);
      setQuizzes(quizzesResponse.data);

      const taskResponses = await Promise.all(
        moduleTopics.map(topic =>
          api.get<TaskItem[]>(`/tasks/?topic=${topic.id}`, requestConfig),
        ),
      );

      if (requestId !== moduleRequestIdRef.current) return;

      setTasks(taskResponses.flatMap(response => response.data));
    } catch (requestError) {
      if (requestId === moduleRequestIdRef.current) {
        console.error('Не удалось загрузить содержимое модуля:', requestError);
        setError('Не удалось загрузить содержимое модуля.');
      }
    } finally {
      if (requestId === moduleRequestIdRef.current) {
        setLoadingModule(false);
      }
    }
  }, []);

  const refreshMap = useCallback(async () => {
    if (refreshInProgressRef.current) return;

    refreshInProgressRef.current = true;

    const requestId = ++mapRequestIdRef.current;
    const openedModuleId = selectedModuleIdRef.current;
    const requestConfig = {
      params: { _refresh: Date.now() },
    };

    setRefreshing(true);
    setError('');

    if (modulesRef.current.length === 0) {
      setLoadingMap(true);
    }

    try {
      const [moduleResponse, mapResponse] = await Promise.all([
        api.get<ModuleRecord[]>('/modules/', requestConfig),
        api.get<ModuleProgress[]>('/knowledge-map/', requestConfig),
      ]);

      if (requestId !== mapRequestIdRef.current) return;

      const mapById = new Map(
        mapResponse.data.map(item => [item.id, item]),
      );

      const sortedModules = [...moduleResponse.data].sort(
        (first, second) =>
          (first.order ?? 0) - (second.order ?? 0)
          || first.id - second.id,
      );

      const mergedModules: ModuleCardData[] = sortedModules.map(
        (module, index) => {
          const progressData = mapById.get(module.id);
          const moduleTopics = progressData?.topics ?? [];
          const assessedTopics = moduleTopics.filter(topic => topic.total > 0);

          const calculatedProgress = assessedTopics.length
            ? Math.round(
                assessedTopics.reduce(
                  (sum, topic) => sum + topic.progress,
                  0,
                ) / assessedTopics.length,
              )
            : 0;

          const calculatedComplete =
            assessedTopics.length > 0
            && assessedTopics.every(topic => topic.progress >= 70);

          const allPreviousModulesComplete = sortedModules
            .slice(0, index)
            .every(previousModule => {
              const previousProgress = mapById.get(previousModule.id);

              if (typeof previousProgress?.is_completed === 'boolean') {
                return previousProgress.is_completed;
              }

              return getFallbackModuleCompletion(previousProgress);
            });

          const lockedFromTopicData =
            moduleTopics.length > 0
            && moduleTopics.every(topic => topic.is_locked);

          const isLocked = isTeacher
            ? false
            : (
                index > 0
                && (
                  !allPreviousModulesComplete
                  || Boolean(progressData?.is_locked)
                  || lockedFromTopicData
                )
              );

          return {
            ...module,
            topics: moduleTopics,
            is_locked: isLocked,
            is_completed:
              progressData?.is_completed ?? calculatedComplete,
            progress: progressData?.progress ?? calculatedProgress,
          };
        },
      );

      setModules(mergedModules);
      modulesRef.current = mergedModules;

      if (
        openedModuleId !== null
        && selectedModuleIdRef.current === openedModuleId
        && mergedModules.some(module => module.id === openedModuleId)
      ) {
        await loadModuleContent(openedModuleId);
      }
    } catch (requestError) {
      if (requestId === mapRequestIdRef.current) {
        console.error('Не удалось обновить карту знаний:', requestError);
        setError(
          'Не удалось загрузить список модулей. Попробуйте обновить карту.',
        );
      }
    } finally {
      refreshInProgressRef.current = false;

      if (requestId === mapRequestIdRef.current) {
        setLoadingMap(false);
        setRefreshing(false);
      }
    }
  }, [isTeacher, loadModuleContent]);

  useEffect(() => {
    void refreshMap();
  }, [refreshMap]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'visible') return;

      const now = Date.now();
      if (now - lastAutoRefreshRef.current < 1200) return;

      lastAutoRefreshRef.current = now;
      void refreshMap();
    };

    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);

    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refreshMap]);

  const selectedModule = useMemo(
    () => modules.find(module => module.id === selectedModuleId) ?? null,
    [modules, selectedModuleId],
  );

  const selectedTopic = useMemo(
    () => topics.find(topic => topic.id === selectedTopicId) ?? null,
    [topics, selectedTopicId],
  );

  const selectedTopicTasks = useMemo(
    () => tasks.filter(task => task.topic === selectedTopicId),
    [tasks, selectedTopicId],
  );

  const selectedActivityTasks = useMemo(() => {
    if (
      selectedTopicSection !== 'tasks'
      && selectedTopicSection !== 'calculations'
      && selectedTopicSection !== 'schemes'
      && selectedTopicSection !== 'emulations'
    ) {
      return [];
    }

    return selectedTopicTasks.filter(
      task =>
        !isTestTask(task.type)
        && getTaskSection(task.type) === selectedTopicSection,
    );
  }, [selectedTopicTasks, selectedTopicSection]);

  const topicQuizzes = useMemo(
    () => quizzes.filter(quiz => quiz.topic === selectedTopicId),
    [quizzes, selectedTopicId],
  );

  const openModule = async (module: ModuleCardData) => {
    if (!isTeacher && module.is_locked) return;

    selectedModuleIdRef.current = module.id;
    setSelectedModuleId(module.id);
    setSelectedTopicId(null);
    setSelectedTopicSection(null);
    setTopics([]);
    setTasks([]);
    setQuizzes([]);
    setError('');

    await loadModuleContent(module.id);
  };

  const returnToModules = () => {
    moduleRequestIdRef.current += 1;
    selectedModuleIdRef.current = null;

    setSelectedModuleId(null);
    setSelectedTopicId(null);
    setSelectedTopicSection(null);
    setTopics([]);
    setTasks([]);
    setQuizzes([]);
    setLoadingModule(false);
    setError('');
  };

  const handleSelectQuiz = (quizId: number) => {
    if (isTeacher) return;
    onSelectQuiz(quizId);
  };

  const handleSelectTask = (taskId: number) => {
    if (isTeacher) return;
    onSelectTask(taskId);
  };

  if (loadingMap && modules.length === 0) {
    return (
      <main style={pageStyle}>
        <p>Загрузка модулей…</p>
      </main>
    );
  }

  if (selectedModule) {
    return (
      <main style={pageStyle}>
        <div style={topActionsStyle}>
          <button
            type="button"
            onClick={returnToModules}
            style={secondaryButtonStyle}
          >
            ← Все модули
          </button>

          <button
            type="button"
            onClick={() => void refreshMap()}
            disabled={refreshing}
            style={refreshButtonStyle(refreshing)}
          >
            {refreshing ? 'Обновление…' : 'Обновить карту'}
          </button>
        </div>

        <h1 style={headingStyle}>{selectedModule.title}</h1>

        {selectedModule.description && (
          <p style={descriptionStyle}>{selectedModule.description}</p>
        )}

        {showProgress && (
          <>
            <div
              style={progressTrackStyle}
              role="progressbar"
              aria-label={`Общий прогресс модуля ${selectedModule.title}`}
              aria-valuenow={clampPercent(selectedModule.progress)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                style={{
                  ...progressBarStyle,
                  width: `${clampPercent(selectedModule.progress)}%`,
                }}
              />
            </div>

            <p style={mutedStyle}>
              Общий прогресс модуля: {clampPercent(selectedModule.progress)}%
            </p>
          </>
        )}

        {error && <p style={errorStyle}>{error}</p>}

        {loadingModule ? (
          <p>Загрузка содержимого модуля…</p>
        ) : selectedTopic ? (
          <section style={sectionStyle}>
            <button
              type="button"
              onClick={() => {
                setSelectedTopicId(null);
                setSelectedTopicSection(null);
              }}
              style={secondaryButtonStyle}
            >
              ← К темам модуля
            </button>

            <h2>{selectedTopic.title}</h2>

            <div style={topicSectionsStyle}>
              <button
                type="button"
                onClick={() => setSelectedTopicSection('lecture')}
                style={topicSectionButtonStyle(
                  selectedTopicSection === 'lecture',
                )}
              >
                Лекция
              </button>

              <button
                type="button"
                onClick={() => setSelectedTopicSection('quizzes')}
                style={topicSectionButtonStyle(
                  selectedTopicSection === 'quizzes',
                )}
              >
                Тесты
              </button>

              {(
                [
                  ['tasks', 'Задания'],
                  ['calculations', 'Расчётные задачи'],
                  ['schemes', 'Интерактивные схемы'],
                  ['emulations', 'Эмуляции'],
                ] as const
              ).map(([section, title]) => (
                <button
                  key={section}
                  type="button"
                  onClick={() => setSelectedTopicSection(section)}
                  style={topicSectionButtonStyle(
                    selectedTopicSection === section,
                  )}
                >
                  {title}
                </button>
              ))}
            </div>

            {selectedTopicSection === 'lecture' && (
              <section style={sectionStyle}>
                <h3>Лекция</h3>

                {selectedTopic.content_html.trim() ? (
                  <div
                    style={topicContentStyle}
                    dangerouslySetInnerHTML={{
                      __html: prepareTopicContent(
                        selectedTopic.content_html,
                      ),
                    }}
                  />
                ) : (
                  <p style={mutedStyle}>
                    Материал лекции пока не добавлен.
                  </p>
                )}
              </section>
            )}

            {selectedTopicSection === 'quizzes' && (
              <section style={sectionStyle}>
                <h3>Тесты</h3>

                {topicQuizzes.length === 0 ? (
                  <p style={mutedStyle}>
                    В этой теме пока нет тестов.
                  </p>
                ) : (
                  <div style={itemListStyle}>
                    {topicQuizzes.map(quiz => (
                      <article key={quiz.id} style={itemCardStyle}>
                        <div style={itemInfoStyle}>
                          <strong>{quiz.title}</strong>
                          <p style={mutedStyle}>
                            {quiz.question_count} вопросов ·{' '}
                            {quiz.time_limit_minutes} мин. · проходной балл{' '}
                            {quiz.pass_percent}%
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSelectQuiz(quiz.id)}
                          disabled={isTeacher}
                          title={
                            isTeacher
                              ? 'Преподаватель может просматривать тесты, но не проходить их'
                              : undefined
                          }
                          style={{
                            ...primaryButtonStyle,
                            ...itemActionButtonStyle,
                            ...(isTeacher ? disabledButtonStyle : {}),
                          }}
                        >
                          {isTeacher
                            ? 'Просмотр без прохождения'
                            : 'Начать тест'}
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}

            {(
              selectedTopicSection === 'tasks'
              || selectedTopicSection === 'calculations'
              || selectedTopicSection === 'schemes'
              || selectedTopicSection === 'emulations'
            ) && (
              <section style={sectionStyle}>
                <h3>{activityTitles[selectedTopicSection]}</h3>

                {selectedActivityTasks.length === 0 ? (
                  <p style={mutedStyle}>
                    В этой теме пока нет материалов в этом разделе.
                  </p>
                ) : (
                  <div style={itemListStyle}>
                    {selectedActivityTasks.map(task => (
                      <article key={task.id} style={itemCardStyle}>
                        <div style={itemInfoStyle}>
                          <strong>{task.question_text}</strong>
                          <p style={mutedStyle}>
                            {task.points}{' '}
                            {task.points === 1 ? 'балл' : 'балла'}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSelectTask(task.id)}
                          disabled={isTeacher}
                          title={
                            isTeacher
                              ? 'Преподаватель может просматривать задания, но не выполнять их'
                              : undefined
                          }
                          style={{
                            ...primaryButtonStyle,
                            ...itemActionButtonStyle,
                            ...(isTeacher ? disabledButtonStyle : {}),
                          }}
                        >
                          {isTeacher
                            ? 'Просмотр без выполнения'
                            : 'Открыть'}
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}
          </section>
        ) : topics.length === 0 ? (
          <p style={mutedStyle}>В этом модуле пока нет доступных тем.</p>
        ) : (
          <section style={sectionStyle}>
            <h2>Темы модуля</h2>

            {showProgress && (
              <p style={mutedStyle}>
                Прогресс рассчитывается отдельно для каждой темы.
              </p>
            )}

            <div style={itemListStyle}>
              {topics.map(topic => {
                const topicProgress = selectedModule.topics.find(
                  item => item.topic_id === topic.id,
                );

                const progressPercent = clampPercent(
                  topicProgress?.progress,
                );
                const done = topicProgress?.done ?? 0;
                const total = topicProgress?.total ?? 0;

                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => {
                      setSelectedTopicId(topic.id);
                      setSelectedTopicSection(null);
                    }}
                    style={topicButtonStyle}
                  >
                    <span style={topicButtonContentStyle}>
                      <span style={topicTitleRowStyle}>
                        <strong>{topic.title}</strong>

                        {showProgress && (
                          <span style={topicPercentStyle}>
                            {progressPercent}%
                          </span>
                        )}
                      </span>

                      {showProgress && (
                        <>
                          <span
                            style={topicProgressTrackStyle}
                            role="progressbar"
                            aria-label={`Прогресс по теме ${topic.title}`}
                            aria-valuenow={progressPercent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                          >
                            <span
                              style={{
                                ...topicProgressBarStyle,
                                width: `${progressPercent}%`,
                              }}
                            />
                          </span>

                          <span style={topicDetailsRowStyle}>
                            <span style={mutedStyle}>
                              Выполнено: {done} из {total}
                            </span>

                            {topic.deadline_at && (
                              <span style={mutedStyle}>
                                Дедлайн: {formatDate(topic.deadline_at)}
                              </span>
                            )}
                          </span>
                        </>
                      )}

                      {!showProgress && topic.deadline_at && (
                        <span style={mutedStyle}>
                          Дедлайн: {formatDate(topic.deadline_at)}
                        </span>
                      )}
                    </span>

                    <span style={topicArrowStyle} aria-hidden="true">
                      →
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </main>
    );
  }

  return (
    <main style={pageStyle}>
      <div style={headerStyle}>
        <h1 style={headingStyle}>Учебные модули</h1>

        <div style={topActionsStyle}>
          <button
            type="button"
            onClick={() => void refreshMap()}
            disabled={refreshing}
            style={refreshButtonStyle(refreshing)}
          >
            {refreshing ? 'Обновление…' : 'Обновить карту'}
          </button>

          <button
            type="button"
            onClick={onLogout}
            style={logoutButtonStyle}
          >
            Выйти
          </button>
        </div>
      </div>

      <p style={descriptionStyle}>
        {isTeacher
          ? 'Преподавателю доступны все модули, лекции, тесты и задания для просмотра. Проходить тесты и выполнять задания нельзя.'
          : isStaff
            ? 'Администратору доступны учебные модули и материалы.'
            : 'Модули открываются последовательно. Чтобы перейти дальше, наберите не менее 70% по каждой оцениваемой теме предыдущих модулей.'}
      </p>

      {error && <p style={errorStyle}>{error}</p>}

      {refreshing && modules.length > 0 && (
        <p style={mutedStyle}>Обновляем данные карты…</p>
      )}

      {modules.length === 0 ? (
        <p style={mutedStyle}>Модули пока не добавлены.</p>
      ) : (
        <section style={moduleGridStyle}>
          {modules.map((module, index) => (
            <article
              key={module.id}
              style={{
                ...moduleCardStyle,
                ...(
                  !isTeacher && module.is_locked
                    ? lockedCardStyle
                    : {}
                ),
              }}
            >
              <div style={moduleCardHeaderStyle}>
                <span style={moduleNumberStyle}>МОДУЛЬ {index + 1}</span>
                <span>
                  {!isTeacher && module.is_locked
                    ? '🔒 Заблокирован'
                    : showProgress && module.is_completed
                      ? '✓ Пройден'
                      : 'Доступен'}
                </span>
              </div>

              <h2 style={moduleTitleStyle}>{module.title}</h2>

              {module.description && (
                <p style={mutedStyle}>{module.description}</p>
              )}

              {showProgress && (
                <>
                  <div
                    style={progressTrackStyle}
                    role="progressbar"
                    aria-label={`Общий прогресс модуля ${module.title}`}
                    aria-valuenow={clampPercent(module.progress)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      style={{
                        ...progressBarStyle,
                        width: `${clampPercent(module.progress)}%`,
                      }}
                    />
                  </div>

                  <p style={mutedStyle}>
                    Общий прогресс модуля: {clampPercent(module.progress)}%
                  </p>
                </>
              )}

              <button
                type="button"
                onClick={() => void openModule(module)}
                disabled={!isTeacher && module.is_locked}
                style={{
                  ...primaryButtonStyle,
                  ...moduleActionButtonStyle,
                  ...(
                    !isTeacher && module.is_locked
                      ? disabledButtonStyle
                      : {}
                  ),
                }}
              >
                {!isTeacher && module.is_locked
                  ? 'Сначала пройдите предыдущие модули'
                  : 'Открыть модуль'}
              </button>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}

const pageStyle = {
  width: 'min(1280px, calc(100% - 32px))',
  margin: '30px auto',
  padding: '20px',
  boxSizing: 'border-box' as const,
  fontFamily: 'Arial, sans-serif',
  color: '#1f2937',
};

const headerStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '16px',
  flexWrap: 'wrap' as const,
};

const topActionsStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  flexWrap: 'wrap' as const,
};

const headingStyle = {
  margin: '12px 0',
  color: '#2563eb',
};

const descriptionStyle = {
  color: '#4b5563',
  lineHeight: 1.6,
};

const moduleGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
  alignItems: 'stretch',
  gap: '16px',
  marginTop: '24px',
};

const moduleCardStyle = {
  display: 'flex',
  flexDirection: 'column' as const,
  gap: '10px',
  minWidth: 0,
  minHeight: '280px',
  padding: '20px',
  boxSizing: 'border-box' as const,
  border: '1px solid #bfdbfe',
  borderRadius: '10px',
  background: 'white',
  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)',
};

const lockedCardStyle = {
  borderColor: '#d1d5db',
  background: '#f9fafb',
};

const moduleCardHeaderStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: '8px',
  color: '#4b5563',
  fontSize: '13px',
};

const moduleNumberStyle = {
  color: '#2563eb',
  fontWeight: 'bold' as const,
};

const moduleTitleStyle = {
  margin: '4px 0',
  fontSize: '20px',
};

const moduleActionButtonStyle = {
  width: '100%',
  minHeight: '46px',
  marginTop: 'auto',
  whiteSpace: 'normal' as const,
};

const progressTrackStyle = {
  height: '8px',
  overflow: 'hidden',
  borderRadius: '999px',
  background: '#e5e7eb',
};

const progressBarStyle = {
  height: '100%',
  borderRadius: '999px',
  background: '#2563eb',
  transition: 'width 0.2s ease',
};

const sectionStyle = {
  display: 'grid',
  gap: '14px',
  marginTop: '24px',
  padding: '18px',
  border: '1px solid #e5e7eb',
  borderRadius: '10px',
  background: 'white',
};

const topicSectionsStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
  gridAutoRows: '1fr',
  gap: '10px',
  marginTop: '8px',
};

const topicSectionButtonStyle = (active: boolean) => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: '48px',
  padding: '12px 16px',
  boxSizing: 'border-box' as const,
  border: active ? '1px solid #2563eb' : '1px solid #d1d5db',
  borderRadius: '8px',
  background: active ? '#eff6ff' : 'white',
  color: active ? '#1d4ed8' : '#374151',
  cursor: 'pointer',
  font: 'inherit',
  fontWeight: active ? 'bold' as const : 'normal' as const,
  textAlign: 'center' as const,
});

const itemListStyle = {
  display: 'grid',
  gap: '12px',
};

const itemCardStyle = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(180px, 220px)',
  alignItems: 'center',
  gap: '16px',
  width: '100%',
  minWidth: 0,
  padding: '14px',
  boxSizing: 'border-box' as const,
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
};

const itemInfoStyle = {
  minWidth: 0,
  overflowWrap: 'anywhere' as const,
};

const itemActionButtonStyle = {
  width: '100%',
  minHeight: '46px',
  padding: '10px 12px',
  boxSizing: 'border-box' as const,
  whiteSpace: 'normal' as const,
  lineHeight: 1.3,
};

const topicButtonStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '16px',
  width: '100%',
  padding: '16px',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
  background: 'white',
  color: '#1f2937',
  textAlign: 'left' as const,
  cursor: 'pointer',
  font: 'inherit',
};

const topicButtonContentStyle = {
  display: 'grid',
  gap: '10px',
  flex: 1,
  minWidth: 0,
};

const topicTitleRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '12px',
};

const topicPercentStyle = {
  flexShrink: 0,
  color: '#1d4ed8',
  fontWeight: 'bold' as const,
};

const topicProgressTrackStyle = {
  display: 'block',
  width: '100%',
  height: '8px',
  overflow: 'hidden',
  borderRadius: '999px',
  background: '#e5e7eb',
};

const topicProgressBarStyle = {
  display: 'block',
  height: '100%',
  borderRadius: '999px',
  background: '#2563eb',
  transition: 'width 0.2s ease',
};

const topicDetailsRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: '8px',
  flexWrap: 'wrap' as const,
};

const topicArrowStyle = {
  flexShrink: 0,
  color: '#6b7280',
};

const topicContentStyle = {
  width: '100%',
  boxSizing: 'border-box' as const,
  padding: 'clamp(16px, 3vw, 32px)',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
  background: 'white',
  lineHeight: 1.8,
  overflowWrap: 'anywhere' as const,
  overflowX: 'auto' as const,
};

const primaryButtonStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: '44px',
  padding: '10px 14px',
  boxSizing: 'border-box' as const,
  border: 'none',
  borderRadius: '6px',
  background: '#2563eb',
  color: 'white',
  cursor: 'pointer',
  font: 'inherit',
  textAlign: 'center' as const,
};

const secondaryButtonStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: '44px',
  padding: '9px 13px',
  boxSizing: 'border-box' as const,
  border: 'none',
  borderRadius: '6px',
  background: '#6b7280',
  color: 'white',
  cursor: 'pointer',
  font: 'inherit',
  textAlign: 'center' as const,
};

const refreshButtonStyle = (disabled: boolean) => ({
  ...secondaryButtonStyle,
  background: disabled ? '#93c5fd' : '#2563eb',
  cursor: disabled ? 'wait' : 'pointer',
});

const logoutButtonStyle = {
  ...secondaryButtonStyle,
  background: '#dc2626',
};

const disabledButtonStyle = {
  background: '#9ca3af',
  cursor: 'not-allowed',
};

const mutedStyle = {
  color: '#6b7280',
  lineHeight: 1.5,
};

const errorStyle = {
  padding: '12px',
  border: '1px solid #fca5a5',
  borderRadius: '8px',
  background: '#fef2f2',
  color: '#991b1b',
};

export default KnowledgeMap;
