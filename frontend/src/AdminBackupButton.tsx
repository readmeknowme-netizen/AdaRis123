import { useEffect, useState } from 'react';
import api from './api/client';

interface CurrentUser {
  role: string;
}

function AdminBackupButton() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    api.get<CurrentUser>('/me/')
      .then(response => {
        setIsAdmin(response.data.role === 'admin');
      })
      .catch(() => {
        setIsAdmin(false);
      });
  }, []);

  const downloadBackup = async () => {
    setLoading(true);
    setMessage('');

    try {
      const response = await api.get('/admin/backup/', {
        responseType: 'blob',
      });

      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');

      link.href = url;
      link.download = `aos-backup-${new Date()
        .toISOString()
        .replaceAll(':', '-')}.sql`;

      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      setMessage('Резервная копия скачана.');
    } catch {
      setMessage('Не удалось создать резервную копию.');
    } finally {
      setLoading(false);
    }
  };

  if (!isAdmin) {
    return null;
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void downloadBackup()}
        disabled={loading}
        style={{
          padding: '10px 16px',
          marginBottom: '16px',
          background: '#059669',
          color: 'white',
          border: 'none',
          borderRadius: '6px',
          cursor: loading ? 'wait' : 'pointer',
        }}
      >
        {loading ? 'Создание копии…' : 'Скачать резервную копию БД'}
      </button>

      {message && <p role="status">{message}</p>}
    </div>
  );
}

export default AdminBackupButton;
