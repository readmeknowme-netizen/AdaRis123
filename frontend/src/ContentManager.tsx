import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Editor } from '@tiptap/core';
import DOMPurify from 'dompurify';
import api from './api/client';
import RichTextEditor from './RichTextEditor';

type TaskType =
  | 'text'
  | 'calc'
  | 'subnet'
  | 'cli'
  | 'test'
  | 'scheme'
  | 'capture';

type ContentSection =
  | 'modules'
  | 'topics'
  | 'tasks'
  | 'quizzes'
  | 'calculations'
  | 'schemes'
  | 'capture'
  | 'subnet'
  | 'emulations';

type TaskSection = Exclude<
  ContentSection,
  'modules' | 'topics' | 'quizzes'
>;

interface ModuleItem {
  id: number;
  title: string;
  order: number;
  description: string;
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

interface SchemeNode {
  id: string;
  label: string;
  x: number;
  y: number;
}

interface SchemeEdge {
  from: string;
  to: string;
}

interface SchemeData {
  nodes: SchemeNode[];
}

interface TaskItem {
  id: number;
  topic: number;
  type: TaskType;
  question_text: string;
  expected_text_answer: string;
  correct_answer: unknown;
  scheme_data?: SchemeData | null;
  explanation: string;
  recommendation: string;
  points: number;
  time_limit_minutes: number;
  ip_address: string;
  mask_prefix: number | null;
}

interface QuizItem {
  id: number;
  topic: number;
  task: number | null;
  title: string;
  question_count: number;
  time_limit_minutes: number;
  pass_percent: number;
}

interface QuizOption {
  id: string;
  text: string;
}

interface AnswerData {
  options: QuizOption[];
  correct: string;
}

interface ContentManagerProps {
  onBack: () => void;
}

const DEFAULT_OPTIONS: QuizOption[] = [
  { id: 'a', text: '' },
  { id: 'b', text: '' },
];

const DEFAULT_SCHEME_NODES: SchemeNode[] = [
  { id: 'pc1', label: 'Компьютер 1', x: 120, y: 160 },
  { id: 'switch1', label: 'Коммутатор', x: 400, y: 160 },
  { id: 'pc2', label: 'Компьютер 2', x: 680, y: 160 },
];

const SECTION_DEFAULT_TYPE: Record<TaskSection, TaskType> = {
  tasks: 'text',
  calculations: 'calc',
  schemes: 'scheme',
  capture: 'capture',
  subnet: 'subnet',
  emulations: 'cli',
};

const TASK_TYPE_LABELS: Record<TaskType, string> = {
  text: 'Текстовое задание',
  test: 'Тест',
  calc: 'Расчётная задача',
  subnet: 'Калькулятор подсетей',
  scheme: 'Интерактивная схема',
  capture: 'Анализ сетевого захвата',
  cli: 'Эмуляция CLI',
};

const SECTION_TITLES: Record<TaskSection, string> = {
  tasks: 'Текстовые задания',
  calculations: 'Расчётные задачи',
  schemes: 'Интерактивные схемы',
  capture: 'Анализ сетевого захвата',
  subnet: 'Калькулятор подсетей',
  emulations: 'Эмуляции CLI',
};

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li',
  'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'caption', 'figure', 'figcaption', 'img', 'a', 'code', 'pre',
  'hr', 'span', 'div',
];

const ALLOWED_ATTR = [
  'href', 'src', 'alt', 'title', 'style',
  'colspan', 'rowspan', 'target', 'rel',
];

function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
  });
}

function toDateTimeLocal(value: string | null | undefined): string {
  if (!value) return '';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

function fromDateTimeLocal(value: string): string | null {
  if (!value) return null;

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function formatDate(value: string | null): string {
  if (!value) return 'Не задана';

  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('ru-RU');
}

function readAnswerData(value: unknown): AnswerData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const data = value as Record<string, unknown>;
  if (!Array.isArray(data.options) || typeof data.correct !== 'string') {
    return null;
  }

  const options: QuizOption[] = [];

  for (const item of data.options) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return null;
    }

    const option = item as Record<string, unknown>;
    if (typeof option.id !== 'string' || typeof option.text !== 'string') {
      return null;
    }

    options.push({ id: option.id, text: option.text });
  }

  return { options, correct: data.correct };
}

function readTextAnswer(value: unknown): string {
  if (typeof value === 'string') return value;

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return '';
  }

  const data = value as Record<string, unknown>;

  if (typeof data.commands === 'string') {
    return data.commands;
  }

  if (Array.isArray(data.commands)) {
    return data.commands
      .filter((command): command is string => typeof command === 'string')
      .join('\n');
  }

  return '';
}

function readSchemeEdges(value: unknown): SchemeEdge[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return [];
  }

  const data = value as Record<string, unknown>;
  if (!Array.isArray(data.edges)) return [];

  return data.edges.filter(
    (edge): edge is SchemeEdge =>
      Boolean(edge)
      && typeof edge === 'object'
      && !Array.isArray(edge)
      && typeof (edge as Record<string, unknown>).from === 'string'
      && typeof (edge as Record<string, unknown>).to === 'string',
  );
}

function readSchemeNodes(value: unknown): SchemeNode[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return DEFAULT_SCHEME_NODES;
  }

  const data = value as Record<string, unknown>;
  if (!Array.isArray(data.nodes)) return DEFAULT_SCHEME_NODES;

  const nodes = data.nodes.filter(
    (node): node is SchemeNode =>
      Boolean(node)
      && typeof node === 'object'
      && !Array.isArray(node)
      && typeof (node as Record<string, unknown>).id === 'string'
      && typeof (node as Record<string, unknown>).label === 'string'
      && typeof (node as Record<string, unknown>).x === 'number'
      && typeof (node as Record<string, unknown>).y === 'number',
  );

  return nodes.length ? nodes : DEFAULT_SCHEME_NODES;
}

function nextOptionId(options: QuizOption[]): string {
  const used = new Set(options.map(option => option.id));
  let index = 0;

  while (true) {
    let current = index;
    let id = '';

    do {
      id = String.fromCharCode(97 + current % 26) + id;
      current = Math.floor(current / 26) - 1;
    } while (current >= 0);

    if (!used.has(id)) return id;
    index += 1;
  }
}

function getErrorMessage(error: any, fallback: string): string {
  const data = error?.response?.data;

  if (typeof data?.detail === 'string') return data.detail;

  if (data && typeof data === 'object') {
    const messages = Object.values(data)
      .flatMap(value => Array.isArray(value) ? value : [value])
      .filter((value): value is string => typeof value === 'string');

    if (messages.length) return messages.join(' ');
  }

  return fallback;
}

function parseSchemeNodes(value: string): SchemeNode[] {
  return value
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const [id, label, x, y] = line.split('|').map(part => part.trim());

      return {
        id,
        label,
        x: Number(x),
        y: Number(y),
      };
    });
}

function parseSchemeEdges(value: string): SchemeEdge[] {
  return value
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const [from, to] = line.split('|').map(part => part.trim());
      return { from, to };
    });
}

function formatSchemeNodes(nodes: SchemeNode[]): string {
  return nodes
    .map(node => `${node.id}|${node.label}|${node.x}|${node.y}`)
    .join('\n');
}

function formatSchemeEdges(edges: SchemeEdge[]): string {
  return edges.map(edge => `${edge.from}|${edge.to}`).join('\n');
}

function ContentManager({ onBack }: ContentManagerProps) {
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [activeSection, setActiveSection] =
    useState<ContentSection>('modules');

  const [moduleId, setModuleId] = useState<number | null>(null);
  const [moduleTitle, setModuleTitle] = useState('');
  const [moduleOrder, setModuleOrder] = useState('0');
  const [moduleDescription, setModuleDescription] = useState('');

  const [topicId, setTopicId] = useState<number | null>(null);
  const [topicModule, setTopicModule] = useState('');
  const [topicTitle, setTopicTitle] = useState('');
  const [topicContent, setTopicContent] = useState('');
  const [topicOrder, setTopicOrder] = useState('0');
  const [topicAvailable, setTopicAvailable] = useState(true);
  const [topicOpensAt, setTopicOpensAt] = useState('');
  const [topicDeadlineAt, setTopicDeadlineAt] = useState('');
  const [topicEditorResetKey, setTopicEditorResetKey] = useState(0);
  const [uploadingImage, setUploadingImage] = useState(false);
  const topicContentRef = useRef<Editor | null>(null);

  const [taskId, setTaskId] = useState<number | null>(null);
  const [taskTopic, setTaskTopic] = useState('');
  const [taskType, setTaskType] = useState<TaskType>('text');
  const [taskQuestion, setTaskQuestion] = useState('');
  const [taskAnswer, setTaskAnswer] = useState('');
  const [taskExplanation, setTaskExplanation] = useState('');
  const [taskRecommendation, setTaskRecommendation] = useState('');
  const [taskPoints, setTaskPoints] = useState('1');
  const [taskTimeLimit, setTaskTimeLimit] = useState('10');
  const [taskIp, setTaskIp] = useState('');
  const [taskMask, setTaskMask] = useState('');
  const [schemeNodesText, setSchemeNodesText] = useState(
    formatSchemeNodes(DEFAULT_SCHEME_NODES),
  );
  const [schemeEdgesText, setSchemeEdgesText] = useState(
    'pc1|switch1\nswitch1|pc2',
  );

  const [quizId, setQuizId] = useState<number | null>(null);
  const [quizTaskId, setQuizTaskId] = useState<number | null>(null);
  const [quizTopic, setQuizTopic] = useState('');
  const [quizQuestion, setQuizQuestion] = useState('');
  const [quizOptions, setQuizOptions] =
    useState<QuizOption[]>(DEFAULT_OPTIONS);
  const [quizCorrectOption, setQuizCorrectOption] = useState('a');
  const [quizExplanation, setQuizExplanation] = useState('');
  const [quizRecommendation, setQuizRecommendation] = useState('');
  const [quizTimeLimit, setQuizTimeLimit] = useState('10');
  const [quizPassPercent, setQuizPassPercent] = useState('70');

  const loadAll = async () => {
    try {
      const [moduleResponse, topicResponse, taskResponse, quizResponse] =
        await Promise.all([
          api.get<ModuleItem[]>('/modules/'),
          api.get<TopicItem[]>('/topics/'),
          api.get<TaskItem[]>('/tasks/'),
          api.get<QuizItem[]>('/quizzes/'),
        ]);

      setModules(moduleResponse.data);
      setTopics(topicResponse.data);
      setTasks(taskResponse.data);
      setQuizzes(quizResponse.data);
      setError('');
    } catch (requestError) {
      setError(getErrorMessage(
        requestError,
        'Не удалось загрузить учебный контент.',
      ));
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const resetModuleForm = () => {
    setModuleId(null);
    setModuleTitle('');
    setModuleOrder('0');
    setModuleDescription('');
  };

  const resetTopicForm = () => {
    setTopicId(null);
    setTopicModule('');
    setTopicTitle('');
    setTopicContent('');
    setTopicOrder('0');
    setTopicAvailable(true);
    setTopicOpensAt('');
    setTopicDeadlineAt('');
    setTopicEditorResetKey(key => key + 1);
  };

  const resetTaskForm = (type: TaskType = 'text') => {
    setTaskId(null);
    setTaskTopic('');
    setTaskType(type);
    setTaskQuestion('');
    setTaskAnswer('');
    setTaskExplanation('');
    setTaskRecommendation('');
    setTaskPoints('1');
    setTaskTimeLimit('10');
    setTaskIp('');
    setTaskMask('');
    setSchemeNodesText(formatSchemeNodes(DEFAULT_SCHEME_NODES));
    setSchemeEdgesText('pc1|switch1\nswitch1|pc2');
  };

  const resetQuizForm = () => {
    setQuizId(null);
    setQuizTaskId(null);
    setQuizTopic('');
    setQuizQuestion('');
    setQuizOptions(DEFAULT_OPTIONS);
    setQuizCorrectOption('a');
    setQuizExplanation('');
    setQuizRecommendation('');
    setQuizTimeLimit('10');
    setQuizPassPercent('70');
  };

  const openTaskSection = (section: TaskSection) => {
    setActiveSection(section);

    if (taskId === null) {
      resetTaskForm(SECTION_DEFAULT_TYPE[section]);
    }
  };

  const addQuizOption = () => {
    setQuizOptions(options => [
      ...options,
      { id: nextOptionId(options), text: '' },
    ]);
  };

  const updateQuizOption = (id: string, text: string) => {
    setQuizOptions(options =>
      options.map(option => option.id === id ? { ...option, text } : option),
    );
  };

  const removeQuizOption = (id: string) => {
    setQuizOptions(options => {
      if (options.length <= 2) return options;

      const updated = options.filter(option => option.id !== id);

      if (quizCorrectOption === id) {
        setQuizCorrectOption(updated[0]?.id ?? '');
      }

      return updated;
    });
  };

  const saveModule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice('');
    setError('');

    const payload = {
      title: moduleTitle.trim(),
      order: Number(moduleOrder) || 0,
      description: moduleDescription,
    };

    try {
      if (moduleId === null) {
        await api.post('/modules/', payload);
        setNotice('Модуль создан.');
      } else {
        await api.put(`/modules/${moduleId}/`, payload);
        setNotice('Модуль сохранён.');
      }

      resetModuleForm();
      await loadAll();
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Не удалось сохранить модуль.'));
    }
  };

  const uploadTopicImage = async (file: File) => {
    setNotice('');
    setError('');

    const formData = new FormData();
    formData.append('image', file);
    setUploadingImage(true);

    try {
      const response = await api.post<{ url: string }>(
        '/topics/upload-image/',
        formData,
      );

      const editor = topicContentRef.current;

      if (!editor) {
        setError('Редактор темы ещё не готов. Повторите загрузку изображения.');
        return;
      }

      editor.chain().focus().setImage({
        src: response.data.url,
        alt: 'Иллюстрация к теме',
      }).run();

      setNotice('Изображение добавлено в материал темы.');
    } catch (requestError) {
      setError(getErrorMessage(
        requestError,
        'Не удалось загрузить изображение.',
      ));
    } finally {
      setUploadingImage(false);
    }
  };

  const saveTopic = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice('');
    setError('');

    if (!topicModule) {
      setError('Выберите модуль для темы.');
      return;
    }

    const opensAt = fromDateTimeLocal(topicOpensAt);
    const deadlineAt = fromDateTimeLocal(topicDeadlineAt);

    if (opensAt && deadlineAt && new Date(deadlineAt) <= new Date(opensAt)) {
      setError('Дедлайн должен быть позже даты и времени открытия.');
      return;
    }

    const editorHtml = topicContentRef.current?.getHTML() ?? topicContent;
    const payload = {
      module: Number(topicModule),
      title: topicTitle.trim(),
      content_html: sanitizeHtml(editorHtml),
      order: Number(topicOrder) || 0,
      is_available: topicAvailable,
      opens_at: opensAt,
      deadline_at: deadlineAt,
    };

    try {
      if (topicId === null) {
        await api.post('/topics/', payload);
        setNotice('Тема создана.');
      } else {
        await api.put(`/topics/${topicId}/`, payload);
        setNotice('Тема сохранена.');
      }

      resetTopicForm();
      await loadAll();
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Не удалось сохранить тему.'));
    }
  };

  const toggleTopicAvailability = async (topic: TopicItem) => {
    setNotice('');
    setError('');

    try {
      await api.patch(`/topics/${topic.id}/`, {
        is_available: !topic.is_available,
      });

      setNotice(topic.is_available ? 'Тема закрыта.' : 'Тема открыта.');
      await loadAll();
    } catch (requestError) {
      setError(getErrorMessage(
        requestError,
        'Не удалось изменить доступ к теме.',
      ));
    }
  };

  const saveTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice('');
    setError('');

    if (!taskTopic) {
      setError('Выберите тему для задания.');
      return;
    }

    const points = Number(taskPoints);
    const timeLimit = Number(taskTimeLimit);

    if (!Number.isInteger(points) || points < 1) {
      setError('Баллы должны быть целым числом не меньше 1.');
      return;
    }

    if (!Number.isInteger(timeLimit) || timeLimit < 1 || timeLimit > 120) {
      setError('Лимит времени должен быть от 1 до 120 минут.');
      return;
    }

    if (!taskQuestion.trim()) {
      setError('Введите условие задания.');
      return;
    }

    if (
      (taskType === 'text' || taskType === 'calc')
      && !taskAnswer.trim()
    ) {
      setError(
        taskType === 'text'
          ? 'Введите эталонный ответ текстового задания.'
          : 'Введите эталонный ответ расчётной задачи.',
      );
      return;
    }

    if (taskType === 'cli' && !taskAnswer.trim()) {
      setError('Введите эталонные CLI-команды по одной на строку.');
      return;
    }

    let captureExpected: Record<string, unknown> | null = null;

    if (taskType === 'capture') {
      if (!taskAnswer.trim()) {
        setError('Введите эталон анализа захвата в формате JSON.');
        return;
      }

      let parsed: unknown;

      try {
        parsed = JSON.parse(taskAnswer);
      } catch {
        setError('Эталон захвата должен быть корректным JSON.');
        return;
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError('Эталон захвата должен быть JSON-объектом.');
        return;
      }

      captureExpected = parsed as Record<string, unknown>;

      const allowedFields = new Set([
        'packet_count',
        'required_protocols',
        'packets',
      ]);

      if (Object.keys(captureExpected).some(key => !allowedFields.has(key))) {
        setError(
          'Допустимые поля эталона: packet_count, required_protocols, packets.',
        );
        return;
      }

      if (
        !('packet_count' in captureExpected)
        && !('required_protocols' in captureExpected)
        && !('packets' in captureExpected)
      ) {
        setError(
          'Добавьте хотя бы одно условие: количество, протоколы или пакеты.',
        );
        return;
      }
    }

    const maskPrefix = taskMask === '' ? null : Number(taskMask);

    if (
      taskType === 'subnet'
      && (
        !taskIp.trim()
        || maskPrefix === null
        || !Number.isInteger(maskPrefix)
        || maskPrefix < 0
        || maskPrefix > 32
      )
    ) {
      setError('Для подсети укажите IP-адрес и префикс от 0 до 32.');
      return;
    }

    let schemeData: SchemeData = { nodes: [] };
    let schemeEdges: SchemeEdge[] = [];

    if (taskType === 'scheme') {
      schemeData = { nodes: parseSchemeNodes(schemeNodesText) };
      schemeEdges = parseSchemeEdges(schemeEdgesText);

      if (schemeData.nodes.length < 2) {
        setError('Для интерактивной схемы добавьте минимум два узла.');
        return;
      }

      if (schemeData.nodes.some(node =>
        !node.id
        || !node.label
        || !Number.isFinite(node.x)
        || !Number.isFinite(node.y)
        || node.x < 0
        || node.x > 800
        || node.y < 0
        || node.y > 480,
      )) {
        setError(
          'Проверьте узлы: формат id|подпись|x|y, координаты x от 0 до 800, y от 0 до 480.',
        );
        return;
      }

      const nodeIds = new Set(schemeData.nodes.map(node => node.id));

      if (nodeIds.size !== schemeData.nodes.length) {
        setError('Идентификаторы узлов должны быть уникальными.');
        return;
      }

      if (!schemeEdges.length) {
        setError('Укажите минимум одно эталонное соединение.');
        return;
      }

      if (schemeEdges.some(edge =>
        !edge.from
        || !edge.to
        || edge.from === edge.to
        || !nodeIds.has(edge.from)
        || !nodeIds.has(edge.to),
      )) {
        setError(
          'Проверьте соединения: формат id_узла_1|id_узла_2, оба узла должны существовать.',
        );
        return;
      }
    }

    const payload = {
      topic: Number(taskTopic),
      type: taskType,
      question_text: taskQuestion.trim(),
      expected_text_answer:
        taskType === 'text' || taskType === 'calc'
          ? taskAnswer.trim()
          : '',
      correct_answer:
        taskType === 'cli'
          ? { commands: taskAnswer }
          : taskType === 'scheme'
            ? { edges: schemeEdges }
            : taskType === 'capture'
              ? captureExpected ?? {}
              : {},
      scheme_data: taskType === 'scheme' ? schemeData : {},
      explanation: taskExplanation,
      recommendation: taskRecommendation,
      points,
      time_limit_minutes: timeLimit,
      ip_address: taskType === 'subnet' ? taskIp.trim() : '',
      mask_prefix: taskType === 'subnet' ? maskPrefix : null,
    };

    try {
      if (taskId === null) {
        await api.post('/tasks/', payload);
        setNotice('Задание создано.');
      } else {
        await api.put(`/tasks/${taskId}/`, payload);
        setNotice('Задание сохранено.');
      }

      if (isTaskSection(activeSection)) {
        resetTaskForm(SECTION_DEFAULT_TYPE[activeSection]);
      } else {
        resetTaskForm('text');
      }

      await loadAll();
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Не удалось сохранить задание.'));
    }
  };

  const saveQuiz = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice('');
    setError('');

    if (!quizTopic) {
      setError('Выберите тему для теста.');
      return;
    }

    const timeLimit = Number(quizTimeLimit);
    const passPercent = Number(quizPassPercent);
    const options = quizOptions.map(option => ({
      id: option.id.trim(),
      text: option.text.trim(),
    }));
    const optionIds = options.map(option => option.id);

    if (!quizQuestion.trim()) {
      setError('Введите вопрос теста.');
      return;
    }

    if (
      options.length < 2
      || options.some(option => !option.id || !option.text)
      || new Set(optionIds).size !== optionIds.length
      || !optionIds.includes(quizCorrectOption)
    ) {
      setError('Заполните минимум два варианта и отметьте один правильный.');
      return;
    }

    if (!Number.isInteger(timeLimit) || timeLimit < 1 || timeLimit > 120) {
      setError('Лимит времени теста должен быть от 1 до 120 минут.');
      return;
    }

    if (
      !Number.isInteger(passPercent)
      || passPercent < 0
      || passPercent > 100
    ) {
      setError('Порог прохождения должен быть от 0 до 100%.');
      return;
    }

    const taskPayload = {
      topic: Number(quizTopic),
      type: 'test',
      question_text: quizQuestion.trim(),
      expected_text_answer: '',
      correct_answer: {
        options,
        correct: quizCorrectOption,
      },
      scheme_data: {},
      explanation: quizExplanation,
      recommendation: quizRecommendation,
      points: 1,
      time_limit_minutes: timeLimit,
      ip_address: '',
      mask_prefix: null,
    };

    try {
      let linkedTaskId = quizTaskId;

      if (linkedTaskId === null) {
        const taskResponse = await api.post<TaskItem>(
          '/tasks/',
          taskPayload,
        );
        linkedTaskId = taskResponse.data.id;
      } else {
        await api.put(`/tasks/${linkedTaskId}/`, taskPayload);
      }

      const quizPayload = {
        topic: Number(quizTopic),
        task: linkedTaskId,
        title: quizQuestion.trim(),
        question_count: 1,
        time_limit_minutes: timeLimit,
        pass_percent: passPercent,
      };

      if (quizId === null) {
        await api.post('/quizzes/', quizPayload);
        setNotice('Тест создан.');
      } else {
        await api.put(`/quizzes/${quizId}/`, quizPayload);
        setNotice('Тест сохранён.');
      }

      resetQuizForm();
      await loadAll();
    } catch (requestError) {
      setError(getErrorMessage(
        requestError,
        'Не удалось сохранить тест. Проверьте связь вопроса с тестом.',
      ));
    }
  };

  const removeModule = async (id: number) => {
    if (!window.confirm('Удалить модуль вместе с темами и заданиями?')) return;

    try {
      await api.delete(`/modules/${id}/`);
      setNotice('Модуль удалён.');
      await loadAll();
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Не удалось удалить модуль.'));
    }
  };

  const removeTopic = async (id: number) => {
    if (!window.confirm('Удалить тему вместе с заданиями и тестами?')) return;

    try {
      await api.delete(`/topics/${id}/`);
      setNotice('Тема удалена.');
      await loadAll();
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Не удалось удалить тему.'));
    }
  };

  const removeTask = async (id: number) => {
    if (!window.confirm('Удалить задание?')) return;

    try {
      await api.delete(`/tasks/${id}/`);
      setNotice('Задание удалено.');
      await loadAll();
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Не удалось удалить задание.'));
    }
  };

  const removeQuiz = async (quiz: QuizItem) => {
    if (!window.confirm('Удалить тест вместе с его вопросом?')) return;

    try {
      await api.delete(`/quizzes/${quiz.id}/`);

      if (quiz.task) {
        await api.delete(`/tasks/${quiz.task}/`);
      }

      setNotice('Тест удалён.');
      await loadAll();
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Не удалось удалить тест.'));
    }
  };

  const editModule = (item: ModuleItem) => {
    setModuleId(item.id);
    setModuleTitle(item.title);
    setModuleOrder(String(item.order));
    setModuleDescription(item.description);
  };

  const editTopic = (item: TopicItem) => {
    setTopicId(item.id);
    setTopicModule(String(item.module));
    setTopicTitle(item.title);
    setTopicContent(item.content_html || '');
    setTopicOrder(String(item.order));
    setTopicAvailable(item.is_available);
    setTopicOpensAt(toDateTimeLocal(item.opens_at));
    setTopicDeadlineAt(toDateTimeLocal(item.deadline_at));
    setTopicEditorResetKey(key => key + 1);
  };

  const sectionForTaskType = (type: TaskType): TaskSection => {
    switch (type) {
      case 'text':
      case 'test':
        return 'tasks';
      case 'calc':
        return 'calculations';
      case 'subnet':
        return 'subnet';
      case 'scheme':
        return 'schemes';
      case 'capture':
        return 'capture';
      case 'cli':
        return 'emulations';
    }
  };

  const editTask = (item: TaskItem) => {
    setTaskId(item.id);
    setTaskTopic(String(item.topic));
    setTaskType(item.type);
    setTaskQuestion(item.question_text);
    setTaskAnswer(
      item.type === 'text' || item.type === 'calc'
        ? item.expected_text_answer || ''
        : item.type === 'capture'
          ? JSON.stringify(item.correct_answer ?? {}, null, 2)
          : readTextAnswer(item.correct_answer),
    );
    setTaskExplanation(item.explanation || '');
    setTaskRecommendation(item.recommendation || '');
    setTaskPoints(String(item.points));
    setTaskTimeLimit(String(item.time_limit_minutes || 10));
    setTaskIp(item.ip_address || '');
    setTaskMask(item.mask_prefix === null ? '' : String(item.mask_prefix));

    if (item.type === 'scheme') {
      setSchemeNodesText(formatSchemeNodes(readSchemeNodes(item.scheme_data)));
      setSchemeEdgesText(formatSchemeEdges(readSchemeEdges(item.correct_answer)));
    }

    setActiveSection(sectionForTaskType(item.type));
  };

  const editQuiz = (item: QuizItem) => {
    const linkedTask = tasks.find(task => task.id === item.task);
    const answerData = linkedTask
      ? readAnswerData(linkedTask.correct_answer)
      : null;

    setQuizId(item.id);
    setQuizTaskId(item.task);
    setQuizTopic(String(item.topic));
    setQuizQuestion(linkedTask?.question_text || item.title);
    setQuizOptions(answerData?.options || DEFAULT_OPTIONS);
    setQuizCorrectOption(answerData?.correct || 'a');
    setQuizExplanation(linkedTask?.explanation || '');
    setQuizRecommendation(linkedTask?.recommendation || '');
    setQuizTimeLimit(String(item.time_limit_minutes));
    setQuizPassPercent(String(item.pass_percent));
    setActiveSection('quizzes');
  };

  const isTaskSection = (section: ContentSection): section is TaskSection =>
    section !== 'modules'
    && section !== 'topics'
    && section !== 'quizzes';

  const previewHtml = sanitizeHtml(topicContent);

  const taskCount = (type: TaskType) =>
    tasks.filter(task => task.type === type).length;

  const visibleTasks = tasks.filter(task => {
    if (activeSection === 'tasks') return task.type === 'text';
    if (activeSection === 'calculations') return task.type === 'calc';
    if (activeSection === 'schemes') return task.type === 'scheme';
    if (activeSection === 'capture') return task.type === 'capture';
    if (activeSection === 'subnet') return task.type === 'subnet';
    if (activeSection === 'emulations') return task.type === 'cli';
    return false;
  });

  const sectionDisplay = (section: ContentSection) => ({
    ...sectionStyle,
    display: activeSection === section ? 'block' : 'none',
  });

  const renderTaskTab = (
    section: TaskSection,
    title: string,
    count: number,
  ) => (
    <button
      key={section}
      type="button"
      aria-pressed={activeSection === section}
      onClick={() => openTaskSection(section)}
      style={tabButtonStyle(activeSection === section)}
    >
      {title} ({count})
    </button>
  );

  return (
    <main style={pageStyle}>
      <button type="button" onClick={onBack} style={buttonStyle('#6b7280')}>
        ← Назад в кабинет
      </button>

      <h1 style={{ color: '#2563eb' }}>Управление учебным контентом</h1>

      <nav style={tabsStyle} aria-label="Разделы учебного контента">
        <button
          type="button"
          aria-pressed={activeSection === 'modules'}
          onClick={() => setActiveSection('modules')}
          style={tabButtonStyle(activeSection === 'modules')}
        >
          Модули ({modules.length})
        </button>

        <button
          type="button"
          aria-pressed={activeSection === 'topics'}
          onClick={() => setActiveSection('topics')}
          style={tabButtonStyle(activeSection === 'topics')}
        >
          Темы ({topics.length})
        </button>

        {renderTaskTab('tasks', 'Текстовые задания', taskCount('text'))}

        <button
          type="button"
          aria-pressed={activeSection === 'quizzes'}
          onClick={() => {
            setActiveSection('quizzes');
            if (quizId === null) resetQuizForm();
          }}
          style={tabButtonStyle(activeSection === 'quizzes')}
        >
          Тесты ({quizzes.length})
        </button>

        {renderTaskTab(
          'calculations',
          'Расчётные задачи',
          taskCount('calc'),
        )}
        {renderTaskTab(
          'schemes',
          'Интерактивные схемы',
          taskCount('scheme'),
        )}
        {renderTaskTab(
          'capture',
          'Анализ сетевого захвата',
          taskCount('capture'),
        )}
        {renderTaskTab(
          'subnet',
          'Калькулятор подсетей',
          taskCount('subnet'),
        )}
        {renderTaskTab(
          'emulations',
          'Эмуляции CLI',
          taskCount('cli'),
        )}
      </nav>

      {notice && <p style={noticeStyle}>{notice}</p>}
      {error && <p role="alert" style={errorStyle}>{error}</p>}

      <section style={sectionDisplay('modules')}>
        <h2>Модули</h2>

        <form onSubmit={saveModule} style={formStyle}>
          <label style={labelStyle}>
            Название модуля
            <input
              value={moduleTitle}
              onChange={event => setModuleTitle(event.target.value)}
              required
              style={inputStyle}
            />
          </label>

          <label style={labelStyle}>
            Порядок
            <input
              type="number"
              value={moduleOrder}
              onChange={event => setModuleOrder(event.target.value)}
              style={inputStyle}
            />
          </label>

          <label style={labelStyle}>
            Описание
            <textarea
              value={moduleDescription}
              onChange={event => setModuleDescription(event.target.value)}
              rows={2}
              style={inputStyle}
            />
          </label>

          <div style={actionsStyle}>
            <button type="submit" style={buttonStyle('#2563eb')}>
              {moduleId === null ? 'Создать модуль' : 'Сохранить модуль'}
            </button>

            {moduleId !== null && (
              <button
                type="button"
                onClick={resetModuleForm}
                style={buttonStyle('#6b7280')}
              >
                Отменить
              </button>
            )}
          </div>
        </form>

        <div style={tableWrapperStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={cellStyle}>ID</th>
                <th style={cellStyle}>Название</th>
                <th style={cellStyle}>Порядок</th>
                <th style={cellStyle}>Действия</th>
              </tr>
            </thead>
            <tbody>
              {modules.map(item => (
                <tr key={item.id}>
                  <td style={cellStyle}>{item.id}</td>
                  <td style={cellStyle}>{item.title}</td>
                  <td style={cellStyle}>{item.order}</td>
                  <td style={cellStyle}>
                    <div style={tableActionsStyle}>
                      <button
                        type="button"
                        onClick={() => editModule(item)}
                        style={smallButton('#2563eb')}
                      >
                        Изменить
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeModule(item.id)}
                        style={smallButton('#dc2626')}
                      >
                        Удалить
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {modules.length === 0 && (
                <tr>
                  <td colSpan={4} style={cellStyle}>Модулей пока нет.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section style={sectionDisplay('topics')}>
        <h2>Темы</h2>

        <form onSubmit={saveTopic} style={formStyle}>
          <label style={labelStyle}>
            Модуль
            <select
              value={topicModule}
              onChange={event => setTopicModule(event.target.value)}
              required
              style={inputStyle}
            >
              <option value="">Выберите модуль</option>
              {modules.map(item => (
                <option key={item.id} value={item.id}>{item.title}</option>
              ))}
            </select>
          </label>

          <label style={labelStyle}>
            Название темы
            <input
              value={topicTitle}
              onChange={event => setTopicTitle(event.target.value)}
              required
              style={inputStyle}
            />
          </label>

          <div style={labelStyle}>
            <span>Содержание темы</span>
            <RichTextEditor
              value={topicContent}
              onChange={setTopicContent}
              editorRef={topicContentRef}
              resetKey={topicEditorResetKey}
            />
          </div>

          <section style={previewSectionStyle}>
            <h3 style={{ marginTop: 0 }}>Предпросмотр</h3>
            {previewHtml ? (
              <div
                style={previewContentStyle}
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            ) : (
              <p style={mutedTextStyle}>Материал темы пока пуст.</p>
            )}
          </section>

          <label style={labelStyle}>
            Добавить изображение
            <input
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              disabled={uploadingImage}
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) void uploadTopicImage(file);
                event.target.value = '';
              }}
              style={inputStyle}
            />
            <span style={mutedTextStyle}>
              Максимальный размер — 5 МБ.
              {uploadingImage ? ' Идёт загрузка…' : ''}
            </span>
          </label>

          <label style={labelStyle}>
            Открыть тему с
            <input
              type="datetime-local"
              value={topicOpensAt}
              onChange={event => setTopicOpensAt(event.target.value)}
              style={inputStyle}
            />
          </label>

          <label style={labelStyle}>
            Дедлайн
            <input
              type="datetime-local"
              value={topicDeadlineAt}
              onChange={event => setTopicDeadlineAt(event.target.value)}
              style={inputStyle}
            />
          </label>

          <label style={labelStyle}>
            Порядок
            <input
              type="number"
              value={topicOrder}
              onChange={event => setTopicOrder(event.target.value)}
              style={inputStyle}
            />
          </label>

          <label style={checkboxLabelStyle}>
            <input
              type="checkbox"
              checked={topicAvailable}
              onChange={event => setTopicAvailable(event.target.checked)}
            />
            Доступна обучающимся
          </label>

          <div style={actionsStyle}>
            <button type="submit" style={buttonStyle('#2563eb')}>
              {topicId === null ? 'Создать тему' : 'Сохранить тему'}
            </button>

            {topicId !== null && (
              <button
                type="button"
                onClick={resetTopicForm}
                style={buttonStyle('#6b7280')}
              >
                Отменить
              </button>
            )}
          </div>
        </form>

        <div style={tableWrapperStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={cellStyle}>Тема</th>
                <th style={cellStyle}>Модуль</th>
                <th style={cellStyle}>Открытие</th>
                <th style={cellStyle}>Дедлайн</th>
                <th style={cellStyle}>Доступ</th>
                <th style={cellStyle}>Действия</th>
              </tr>
            </thead>
            <tbody>
              {topics.map(item => (
                <tr key={item.id}>
                  <td style={cellStyle}>{item.title}</td>
                  <td style={cellStyle}>
                    {modules.find(module => module.id === item.module)?.title || '—'}
                  </td>
                  <td style={cellStyle}>{formatDate(item.opens_at)}</td>
                  <td style={cellStyle}>{formatDate(item.deadline_at)}</td>
                  <td style={cellStyle}>
                    {item.is_available ? 'Открыта' : 'Закрыта'}
                  </td>
                  <td style={cellStyle}>
                    <div style={tableActionsStyle}>
                      <button
                        type="button"
                        onClick={() => editTopic(item)}
                        style={smallButton('#2563eb')}
                      >
                        Изменить
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleTopicAvailability(item)}
                        style={smallButton(item.is_available ? '#b45309' : '#059669')}
                      >
                        {item.is_available ? 'Закрыть' : 'Открыть'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeTopic(item.id)}
                        style={smallButton('#dc2626')}
                      >
                        Удалить
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {topics.length === 0 && (
                <tr>
                  <td colSpan={6} style={cellStyle}>Тем пока нет.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {isTaskSection(activeSection) && (
        <section style={sectionStyle}>
          <h2>{SECTION_TITLES[activeSection]}</h2>

          <p style={mutedTextStyle}>
            {activeSection === 'schemes'
              ? 'Задайте узлы схемы и эталонные соединения. Координаты размещаются на поле размером 800 × 480.'
              : activeSection === 'emulations'
                ? 'Создавайте задания для эмуляции CLI. Эталонные команды указываются по одной на строку.'
                : activeSection === 'calculations'
                  ? 'Создавайте расчётные задания с текстовым эталонным ответом.'
                  : activeSection === 'subnet'
                    ? 'Создавайте задания на расчёт параметров IPv4-подсети.'
                    : activeSection === 'capture'
                      ? 'Создавайте задания на анализ сетевого захвата. Эталон задаётся в формате JSON.'
                      : 'Создавайте текстовые задания с эталонным ответом.'}
          </p>

          <form onSubmit={saveTask} style={formStyle}>
            <label style={labelStyle}>
              Тема
              <select
                value={taskTopic}
                onChange={event => setTaskTopic(event.target.value)}
                required
                style={inputStyle}
              >
                <option value="">Выберите тему</option>
                {topics.map(item => (
                  <option key={item.id} value={item.id}>{item.title}</option>
                ))}
              </select>
            </label>

            <label style={labelStyle}>
              Тип задания
              <select
                value={taskType}
                onChange={event => setTaskType(event.target.value as TaskType)}
                disabled={
                  activeSection !== 'tasks'
                  && activeSection !== 'calculations'
                }
                style={inputStyle}
              >
                {activeSection === 'tasks' ? (
                  <option value="text">Текстовое задание</option>
                ) : activeSection === 'calculations' ? (
                  <option value="calc">Расчётная задача</option>
                ) : (
                  <option value={SECTION_DEFAULT_TYPE[activeSection]}>
                    {TASK_TYPE_LABELS[SECTION_DEFAULT_TYPE[activeSection]]}
                  </option>
                )}
              </select>
            </label>

            <label style={labelStyle}>
              Условие задания
              <textarea
                value={taskQuestion}
                onChange={event => setTaskQuestion(event.target.value)}
                rows={3}
                required
                style={inputStyle}
              />
            </label>

            {(taskType === 'text' || taskType === 'calc') && (
              <label style={labelStyle}>
                {taskType === 'text'
                  ? 'Эталонный ответ'
                  : 'Эталонный ответ расчётной задачи'}
                <textarea
                  value={taskAnswer}
                  onChange={event => setTaskAnswer(event.target.value)}
                  rows={3}
                  required
                  style={inputStyle}
                />
              </label>
            )}

            {taskType === 'cli' && (
              <label style={labelStyle}>
                Эталонные команды, по одной на строку
                <textarea
                  value={taskAnswer}
                  onChange={event => setTaskAnswer(event.target.value)}
                  rows={5}
                  required
                  spellCheck={false}
                  style={{ ...inputStyle, fontFamily: 'monospace' }}
                />
              </label>
            )}

            {taskType === 'capture' && (
              <label style={labelStyle}>
                Эталон анализа захвата (JSON)
                <textarea
                  value={taskAnswer}
                  onChange={event => setTaskAnswer(event.target.value)}
                  rows={10}
                  required
                  spellCheck={false}
                  placeholder={'{\n  "packet_count": 1,\n  "required_protocols": ["Ethernet", "IPv4", "ICMP"]\n}'}
                  style={{ ...inputStyle, fontFamily: 'monospace' }}
                />
                <span style={mutedTextStyle}>
                  Допустимые поля: packet_count, required_protocols и packets.
                </span>
              </label>
            )}

            {taskType === 'subnet' && (
              <>
                <label style={labelStyle}>
                  IP-адрес
                  <input
                    value={taskIp}
                    onChange={event => setTaskIp(event.target.value)}
                    placeholder="192.168.14.57"
                    required
                    style={inputStyle}
                  />
                </label>

                <label style={labelStyle}>
                  Маска-префикс
                  <input
                    type="number"
                    min="0"
                    max="32"
                    value={taskMask}
                    onChange={event => setTaskMask(event.target.value)}
                    required
                    style={inputStyle}
                  />
                </label>
              </>
            )}

            {taskType === 'scheme' && (
              <>
                <label style={labelStyle}>
                  Узлы схемы
                  <textarea
                    value={schemeNodesText}
                    onChange={event => setSchemeNodesText(event.target.value)}
                    rows={6}
                    spellCheck={false}
                    required
                    style={{ ...inputStyle, fontFamily: 'monospace' }}
                  />
                  <span style={mutedTextStyle}>
                    Один узел на строку: id|подпись|x|y. Например:
                    pc1|Компьютер 1|120|160. Допустимые координаты: x от 0 до 800,
                    y от 0 до 480.
                  </span>
                </label>

                <label style={labelStyle}>
                  Эталонные соединения
                  <textarea
                    value={schemeEdgesText}
                    onChange={event => setSchemeEdgesText(event.target.value)}
                    rows={5}
                    spellCheck={false}
                    required
                    style={{ ...inputStyle, fontFamily: 'monospace' }}
                  />
                  <span style={mutedTextStyle}>
                    Одно соединение на строку: id_первого_узла|id_второго_узла.
                    Например: pc1|switch1.
                  </span>
                </label>
              </>
            )}

            <label style={labelStyle}>
              Пояснение
              <textarea
                value={taskExplanation}
                onChange={event => setTaskExplanation(event.target.value)}
                rows={3}
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              Рекомендация
              <textarea
                value={taskRecommendation}
                onChange={event => setTaskRecommendation(event.target.value)}
                rows={3}
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              Лимит времени (минуты)
              <input
                type="number"
                min="1"
                max="120"
                value={taskTimeLimit}
                onChange={event => setTaskTimeLimit(event.target.value)}
                required
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              Баллы
              <input
                type="number"
                min="1"
                value={taskPoints}
                onChange={event => setTaskPoints(event.target.value)}
                required
                style={inputStyle}
              />
            </label>

            <div style={actionsStyle}>
              <button type="submit" style={buttonStyle('#2563eb')}>
                {taskId === null ? 'Создать задание' : 'Сохранить задание'}
              </button>

              {taskId !== null && (
                <button
                  type="button"
                  onClick={() =>
                    resetTaskForm(SECTION_DEFAULT_TYPE[activeSection])
                  }
                  style={buttonStyle('#6b7280')}
                >
                  Отменить
                </button>
              )}
            </div>
          </form>

          <div style={tableWrapperStyle}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={cellStyle}>Тип</th>
                  <th style={cellStyle}>Тема</th>
                  <th style={cellStyle}>Условие</th>
                  <th style={cellStyle}>Лимит</th>
                  <th style={cellStyle}>Действия</th>
                </tr>
              </thead>
              <tbody>
                {visibleTasks.map(item => (
                  <tr key={item.id}>
                    <td style={cellStyle}>{TASK_TYPE_LABELS[item.type]}</td>
                    <td style={cellStyle}>
                      {topics.find(topic => topic.id === item.topic)?.title || '—'}
                    </td>
                    <td style={cellStyle}>{item.question_text}</td>
                    <td style={cellStyle}>{item.time_limit_minutes} мин.</td>
                    <td style={cellStyle}>
                      <div style={tableActionsStyle}>
                        <button
                          type="button"
                          onClick={() => editTask(item)}
                          style={smallButton('#2563eb')}
                        >
                          Изменить
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeTask(item.id)}
                          style={smallButton('#dc2626')}
                        >
                          Удалить
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {visibleTasks.length === 0 && (
                  <tr>
                    <td colSpan={5} style={cellStyle}>
                      В этом разделе заданий пока нет.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section style={sectionDisplay('quizzes')}>
        <h2>Тесты</h2>

        <form onSubmit={saveQuiz} style={formStyle}>
          <label style={labelStyle}>
            Тема
            <select
              value={quizTopic}
              onChange={event => setQuizTopic(event.target.value)}
              required
              style={inputStyle}
            >
              <option value="">Выберите тему</option>
              {topics.map(item => (
                <option key={item.id} value={item.id}>{item.title}</option>
              ))}
            </select>
          </label>

          <label style={labelStyle}>
            Вопрос
            <textarea
              value={quizQuestion}
              onChange={event => setQuizQuestion(event.target.value)}
              rows={3}
              required
              style={inputStyle}
            />
          </label>

          <fieldset style={fieldsetStyle}>
            <legend style={legendStyle}>Варианты ответа</legend>

            {quizOptions.map((option, index) => (
              <div key={option.id} style={testOptionRowStyle}>
                <label style={radioLabelStyle}>
                  <input
                    type="radio"
                    name="correct-quiz-option"
                    checked={quizCorrectOption === option.id}
                    onChange={() => setQuizCorrectOption(option.id)}
                  />
                  Правильный
                </label>

                <label style={labelStyle}>
                  Вариант {index + 1}
                  <input
                    value={option.text}
                    onChange={event =>
                      updateQuizOption(option.id, event.target.value)
                    }
                    required
                    style={inputStyle}
                  />
                </label>

                <button
                  type="button"
                  disabled={quizOptions.length <= 2}
                  onClick={() => removeQuizOption(option.id)}
                  style={smallButton(
                    quizOptions.length <= 2 ? '#9ca3af' : '#dc2626',
                  )}
                >
                  Удалить
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={addQuizOption}
              style={buttonStyle('#059669')}
            >
              + Добавить вариант
            </button>
          </fieldset>

          <label style={labelStyle}>
            Пояснение
            <textarea
              value={quizExplanation}
              onChange={event => setQuizExplanation(event.target.value)}
              rows={3}
              style={inputStyle}
            />
          </label>

          <label style={labelStyle}>
            Рекомендация
            <textarea
              value={quizRecommendation}
              onChange={event => setQuizRecommendation(event.target.value)}
              rows={3}
              style={inputStyle}
            />
          </label>

          <label style={labelStyle}>
            Лимит времени (минуты)
            <input
              type="number"
              min="1"
              max="120"
              value={quizTimeLimit}
              onChange={event => setQuizTimeLimit(event.target.value)}
              required
              style={inputStyle}
            />
          </label>

          <label style={labelStyle}>
            Порог прохождения (%)
            <input
              type="number"
              min="0"
              max="100"
              value={quizPassPercent}
              onChange={event => setQuizPassPercent(event.target.value)}
              required
              style={inputStyle}
            />
          </label>

          <div style={actionsStyle}>
            <button type="submit" style={buttonStyle('#2563eb')}>
              {quizId === null ? 'Создать тест' : 'Сохранить тест'}
            </button>

            {quizId !== null && (
              <button
                type="button"
                onClick={resetQuizForm}
                style={buttonStyle('#6b7280')}
              >
                Отменить
              </button>
            )}
          </div>
        </form>

        <div style={tableWrapperStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={cellStyle}>Тема</th>
                <th style={cellStyle}>Вопрос</th>
                <th style={cellStyle}>Время</th>
                <th style={cellStyle}>Порог</th>
                <th style={cellStyle}>Действия</th>
              </tr>
            </thead>
            <tbody>
              {quizzes.map(item => (
                <tr key={item.id}>
                  <td style={cellStyle}>
                    {topics.find(topic => topic.id === item.topic)?.title || '—'}
                  </td>
                  <td style={cellStyle}>
                    {tasks.find(task => task.id === item.task)?.question_text
                      || item.title}
                  </td>
                  <td style={cellStyle}>{item.time_limit_minutes} мин.</td>
                  <td style={cellStyle}>{item.pass_percent}%</td>
                  <td style={cellStyle}>
                    <div style={tableActionsStyle}>
                      <button
                        type="button"
                        onClick={() => editQuiz(item)}
                        style={smallButton('#2563eb')}
                      >
                        Изменить
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeQuiz(item)}
                        style={smallButton('#dc2626')}
                      >
                        Удалить
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {quizzes.length === 0 && (
                <tr>
                  <td colSpan={5} style={cellStyle}>Тестов пока нет.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

const pageStyle = {
  width: 'min(1500px, calc(100% - 32px))',
  margin: '32px auto',
  padding: '20px',
  boxSizing: 'border-box' as const,
  fontFamily: 'Arial, sans-serif',
};

const sectionStyle = {
  marginBottom: '40px',
  padding: '20px',
  border: '1px solid #e5e7eb',
  borderRadius: '10px',
};

const tabsStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))',
  gap: '8px',
  margin: '20px 0',
  paddingBottom: '12px',
  borderBottom: '1px solid #e5e7eb',
};

const tabButtonStyle = (active: boolean) => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '100%',
  minHeight: '44px',
  padding: '10px 12px',
  boxSizing: 'border-box' as const,
  background: active ? '#2563eb' : '#f3f4f6',
  color: active ? '#ffffff' : '#374151',
  border: '1px solid',
  borderColor: active ? '#2563eb' : '#d1d5db',
  borderRadius: '6px',
  cursor: 'pointer',
  fontWeight: active ? 'bold' as const : 'normal' as const,
  textAlign: 'center' as const,
});

const formStyle = {
  display: 'grid',
  gap: '12px',
  marginBottom: '20px',
};

const labelStyle = {
  display: 'grid',
  gap: '6px',
  color: '#374151',
  fontSize: '14px',
};

const checkboxLabelStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  color: '#374151',
  fontSize: '14px',
};

const inputStyle = {
  width: '100%',
  padding: '9px',
  border: '1px solid #d1d5db',
  borderRadius: '6px',
  boxSizing: 'border-box' as const,
  font: 'inherit',
};

const actionsStyle = {
  display: 'flex',
  alignItems: 'stretch',
  gap: '10px',
  flexWrap: 'wrap' as const,
};

const buttonStyle = (background: string) => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: '150px',
  minHeight: '42px',
  padding: '10px 16px',
  boxSizing: 'border-box' as const,
  background,
  color: 'white',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
  textAlign: 'center' as const,
});

const tableActionsStyle = {
  display: 'flex',
  alignItems: 'stretch',
  gap: '6px',
  flexWrap: 'wrap' as const,
};

const smallButton = (background: string) => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: '92px',
  minHeight: '34px',
  padding: '6px 10px',
  boxSizing: 'border-box' as const,
  background,
  color: 'white',
  border: 'none',
  borderRadius: '5px',
  cursor: 'pointer',
  fontSize: '13px',
  textAlign: 'center' as const,
});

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

const previewSectionStyle = {
  padding: '16px',
  border: '1px solid #bfdbfe',
  borderRadius: '8px',
  background: '#eff6ff',
};

const previewContentStyle = {
  width: '100%',
  boxSizing: 'border-box' as const,
  padding: '24px',
  border: '1px solid #e5e7eb',
  borderRadius: '6px',
  background: 'white',
  color: '#374151',
  lineHeight: 1.8,
  overflowX: 'auto' as const,
};

const fieldsetStyle = {
  display: 'grid',
  gap: '12px',
  margin: 0,
  padding: '16px',
  border: '1px solid #d1d5db',
  borderRadius: '8px',
};

const legendStyle = {
  padding: '0 6px',
  color: '#374151',
  fontWeight: 'bold' as const,
};

const testOptionRowStyle = {
  display: 'grid',
  gridTemplateColumns: 'minmax(110px, auto) minmax(220px, 1fr) auto',
  alignItems: 'end',
  gap: '10px',
};

const radioLabelStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  minHeight: '38px',
  color: '#374151',
};

const mutedTextStyle = {
  color: '#6b7280',
  lineHeight: 1.5,
};

const noticeStyle = {
  padding: '12px',
  border: '1px solid #86efac',
  borderRadius: '8px',
  background: '#f0fdf4',
  color: '#166534',
};

const errorStyle = {
  padding: '12px',
  border: '1px solid #fca5a5',
  borderRadius: '8px',
  background: '#fef2f2',
  color: '#991b1b',
};

export default ContentManager;
