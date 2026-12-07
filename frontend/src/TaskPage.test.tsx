/// <reference types="jest" />

import { fireEvent, render, screen } from '@testing-library/react';
import api from './api/client';
import TaskPage from './TaskPage';
import '@testing-library/jest-dom';

jest.mock('./api/client', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

const mockedApi = api as unknown as {
  get: jest.Mock;
  post: jest.Mock;
};

describe('TaskPage: анализ сетевого захвата', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    mockedApi.get.mockResolvedValue({
      data: {
        id: 42,
        type: 'capture',
        question_text: 'Загрузите файл захвата',
        points: 10,
        time_limit_minutes: 5,
      },
    });

    mockedApi.post.mockImplementation(async (url: string) => {
      if (url === '/tasks/42/start/') {
        return {
          data: {
            attempt_id: 7,
            started_at: new Date().toISOString(),
            time_limit_minutes: 5,
          },
        };
      }

      if (url === '/tasks/42/submit-capture/') {
        return { data: { is_correct: true } };
      }

      throw new Error(`Неожиданный запрос: ${url}`);
    });
  });

  it('отправляет выбранный файл и показывает результат', async () => {
    render(<TaskPage taskId={42} onBack={jest.fn()} />);

    const input = await screen.findByLabelText(/Файл сетевого захвата/);
    const file = new File(['test capture'], 'test.pcapng', {
      type: 'application/octet-stream',
    });

    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText('Выбран файл: test.pcapng')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Проверить ответ' }));

    expect(await screen.findByText('✅ Верно!')).toBeInTheDocument();

    const submitCall = mockedApi.post.mock.calls.find(
      ([url]) => url === '/tasks/42/submit-capture/',
    );
    expect(submitCall).toBeDefined();
    expect((submitCall?.[1] as FormData).get('capture')).toBe(file);
  });
});
