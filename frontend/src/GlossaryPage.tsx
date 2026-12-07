import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import api from './api/client';

interface GlossaryTerm {
  id: number;
  term: string;
  definition: string;
  module: number | null;
  module_title: string | null;
}

interface ModuleItem {
  id: number;
  title: string;
}

interface GlossaryPageProps {
  onBack: () => void;
  canManage: boolean;
}

function GlossaryPage({ onBack, canManage }: GlossaryPageProps) {
  const [terms, setTerms] = useState<GlossaryTerm[]>([]);
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [definition, setDefinition] = useState('');
  const [moduleId, setModuleId] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadTerms = async () => {
    const response = await api.get<GlossaryTerm[]>('/glossary/');
    setTerms(response.data);
  };

  useEffect(() => {
    const loadPage = async () => {
      try {
        const termsResponse = await api.get<GlossaryTerm[]>('/glossary/');
        setTerms(termsResponse.data);

        if (canManage) {
          const modulesResponse = await api.get<ModuleItem[]>('/modules/');
          setModules(modulesResponse.data);
        }

        setError('');
      } catch {
        setError('Не удалось загрузить глоссарий.');
      } finally {
        setLoading(false);
      }
    };

    void loadPage();
  }, [canManage]);

  const resetForm = () => {
    setEditingId(null);
    setTerm('');
    setDefinition('');
    setModuleId('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');

    const cleanTerm = term.trim();
    const cleanDefinition = definition.trim();

    if (!cleanTerm || !cleanDefinition) {
      setError('Заполните термин и его определение.');
      return;
    }

    const payload = {
      term: cleanTerm,
      definition: cleanDefinition,
      module: moduleId ? Number(moduleId) : null,
    };

    setSaving(true);

    try {
      if (editingId === null) {
        await api.post('/glossary/', payload);
        setNotice('Термин добавлен.');
      } else {
        await api.put(`/glossary/${editingId}/`, payload);
        setNotice('Термин сохранён.');
      }

      resetForm();
      await loadTerms();
    } catch {
      setError('Не удалось сохранить термин. Проверьте введённые данные.');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (item: GlossaryTerm) => {
    setEditingId(item.id);
    setTerm(item.term);
    setDefinition(item.definition);
    setModuleId(item.module === null ? '' : String(item.module));
    setError('');
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (item: GlossaryTerm) => {
    if (!window.confirm(`Удалить термин «${item.term}»?`)) {
      return;
    }

    setError('');
    setNotice('');

    try {
      await api.delete(`/glossary/${item.id}/`);
      if (editingId === item.id) {
        resetForm();
      }
      setNotice('Термин удалён.');
      await loadTerms();
    } catch {
      setError('Не удалось удалить термин.');
    }
  };

  const filteredTerms = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ru');

    if (!query) {
      return terms;
    }

    return terms.filter(item =>
      item.term.toLocaleLowerCase('ru').includes(query)
      || item.definition.toLocaleLowerCase('ru').includes(query)
      || (item.module_title || '').toLocaleLowerCase('ru').includes(query),
    );
  }, [terms, search]);

  return (
    <main style={pageStyle}>
      <button onClick={onBack} style={backButtonStyle}>
        ← Назад
      </button>

      <h1 style={{ color: '#2563eb' }}>Глоссарий</h1>
      <p style={descriptionStyle}>
        Ищите термин, его определение или название учебного модуля.
      </p>

      {canManage && (
        <section style={formSectionStyle}>
          <h2>{editingId === null ? 'Добавить термин' : 'Редактировать термин'}</h2>

          <form onSubmit={handleSubmit} style={formStyle}>
            <label style={labelStyle}>
              Термин
              <input
                value={term}
                onChange={event => setTerm(event.target.value)}
                required
                maxLength={200}
                placeholder="Например: маршрутизатор"
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              Определение
              <textarea
                value={definition}
                onChange={event => setDefinition(event.target.value)}
                required
                rows={4}
                placeholder="Введите понятное определение термина."
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              Учебный модуль (необязательно)
              <select
                value={moduleId}
                onChange={event => setModuleId(event.target.value)}
                style={inputStyle}
              >
                <option value="">Без привязки к модулю</option>
                {modules.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>

            <div style={actionsStyle}>
              <button type="submit" disabled={saving} style={buttonStyle('#2563eb')}>
                {saving
                  ? 'Сохранение…'
                  : editingId === null
                    ? 'Добавить термин'
                    : 'Сохранить изменения'}
              </button>

              {editingId !== null && (
                <button
                  type="button"
                  onClick={resetForm}
                  style={buttonStyle('#6b7280')}
                >
                  Отменить
                </button>
              )}
            </div>
          </form>
        </section>
      )}

      {notice && <p style={noticeStyle}>{notice}</p>}
      {error && <p role="alert" style={errorStyle}>{error}</p>}

      <label style={labelStyle}>
        Поиск
        <input
          type="search"
          value={search}
          onChange={event => setSearch(event.target.value)}
          placeholder="Введите термин или слово из определения"
          style={inputStyle}
        />
      </label>

      {loading && <p>Загрузка глоссария…</p>}

      {!loading && (
        <>
          <p style={countStyle}>Найдено терминов: {filteredTerms.length}</p>

          {filteredTerms.length === 0 ? (
            <p>
              {terms.length === 0
                ? 'В глоссарии пока нет терминов.'
                : 'По вашему запросу ничего не найдено.'}
            </p>
          ) : (
            <div style={listStyle}>
              {filteredTerms.map(item => (
                <article key={item.id} style={termCardStyle}>
                  <div style={termHeaderStyle}>
                    <div>
                      <h2 style={termTitleStyle}>{item.term}</h2>
                      {item.module_title && (
                        <p style={moduleStyle}>
                          Модуль: {item.module_title}
                        </p>
                      )}
                    </div>

                    {canManage && (
                      <div style={actionsStyle}>
                        <button
                          onClick={() => handleEdit(item)}
                          style={smallButtonStyle('#2563eb')}
                        >
                          Изменить
                        </button>
                        <button
                          onClick={() => void handleDelete(item)}
                          style={smallButtonStyle('#dc2626')}
                        >
                          Удалить
                        </button>
                      </div>
                    )}
                  </div>

                  <p style={definitionStyle}>{item.definition}</p>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}

const pageStyle = {
  maxWidth: '900px',
  margin: '40px auto',
  padding: '20px',
  fontFamily: 'Arial, sans-serif',
};

const backButtonStyle = {
  padding: '9px 14px',
  background: '#6b7280',
  color: 'white',
  border: 'none',
  borderRadius: '6px',
  cursor: 'pointer',
};

const descriptionStyle = {
  color: '#6b7280',
  lineHeight: 1.5,
};

const formSectionStyle = {
  margin: '24px 0',
  padding: '18px',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
  background: '#f9fafb',
};

const formStyle = {
  display: 'grid',
  gap: '14px',
};

const labelStyle = {
  display: 'grid',
  gap: '7px',
  margin: '18px 0',
  color: '#374151',
  fontWeight: 'bold' as const,
};

const inputStyle = {
  width: '100%',
  padding: '11px',
  border: '1px solid #d1d5db',
  borderRadius: '6px',
  boxSizing: 'border-box' as const,
  font: 'inherit',
  fontWeight: 'normal' as const,
  background: 'white',
};

const actionsStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: '8px',
};

const buttonStyle = (background: string) => ({
  padding: '10px 14px',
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

const countStyle = {
  color: '#6b7280',
  fontSize: '14px',
};

const listStyle = {
  display: 'grid',
  gap: '14px',
};

const termCardStyle = {
  padding: '18px',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
  background: '#ffffff',
};

const termHeaderStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  gap: '12px',
  flexWrap: 'wrap' as const,
};

const termTitleStyle = {
  margin: '0 0 8px',
  color: '#1f2937',
};

const moduleStyle = {
  margin: '0 0 10px',
  color: '#6b7280',
  fontSize: '14px',
};

const definitionStyle = {
  margin: 0,
  color: '#374151',
  lineHeight: 1.6,
  whiteSpace: 'pre-wrap' as const,
};

const noticeStyle = {
  padding: '12px',
  border: '1px solid #86efac',
  borderRadius: '6px',
  background: '#f0fdf4',
  color: '#166534',
};

const errorStyle = {
  padding: '12px',
  border: '1px solid #fca5a5',
  borderRadius: '6px',
  background: '#fef2f2',
  color: '#991b1b',
};

export default GlossaryPage;
