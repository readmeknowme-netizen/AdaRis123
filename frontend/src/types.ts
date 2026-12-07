// frontend/src/types.ts

export interface Task {
  id: number;
  title: string;
  task_type: 'subnet' | 'choice';
  question: string;
  ip_address?: string;
  mask_prefix?: number;
  options?: string[];
  points: number;
}

export interface Verdict {
  is_correct: boolean;
  expected?: {
    network: string;
    broadcast: string;
    hosts: number;
  };
  errors: string[];
}

export interface TopicProgress {
  topic_id: number;
  title: string;
  total: number;
  done: number;
  progress: number;
}

export interface ModuleProgress {
  id: number;
  title: string;
  topics: TopicProgress[];
}