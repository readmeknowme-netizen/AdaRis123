import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import TextAlign from '@tiptap/extension-text-align';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  editorRef: { current: Editor | null };
  resetKey: number;
}

function RichTextEditor({
  value,
  onChange,
  editorRef,
  resetKey,
}: RichTextEditorProps) {
  const initialContentRef = useRef(value);
  const latestValueRef = useRef(value);

  // Храним последнее значение, но не подставляем его в редактор
  // при каждом рендере: это могло бы сбрасывать курсор и выделение.
  latestValueRef.current = value;

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        link: {
          openOnClick: false,
          autolink: true,
        },
      }),
      TableKit.configure({
        table: {
          resizable: true,
        },
      }),
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      Image.configure({
        allowBase64: false,
        inline: false,
      }),
      Placeholder.configure({
        placeholder: 'Вставьте текст или начните печатать…',
      }),
    ],
    content: initialContentRef.current || '',
    editorProps: {
      attributes: {
        class: 'rich-text-editor-content',
        role: 'textbox',
        'aria-label': 'Содержание темы',
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      onChange(currentEditor.getHTML());
    },
  });

  useEffect(() => {
    editorRef.current = editor;

    return () => {
      if (editorRef.current === editor) {
        editorRef.current = null;
      }
    };
  }, [editor, editorRef]);

  // Устанавливаем новое содержимое только при выборе другой темы
  // или сбросе формы — не при каждом вводе символа.
  useEffect(() => {
    if (!editor) return;

    editor.commands.setContent(latestValueRef.current || '', {
      emitUpdate: false,
    });
  }, [editor, resetKey]);

  if (!editor) {
    return <p style={loadingStyle}>Загрузка редактора…</p>;
  }

  const insertLink = () => {
    const existingHref = editor.getAttributes('link').href as
      | string
      | undefined;

    const enteredUrl = window.prompt(
      'Введите адрес ссылки:',
      existingHref || 'https://',
    );

    if (enteredUrl === null) return;

    const url = enteredUrl.trim();

    if (!/^https?:\/\//i.test(url) && !/^mailto:/i.test(url)) {
      window.alert(
        'Адрес должен начинаться с http://, https:// или mailto:.',
      );
      return;
    }

    editor
      .chain()
      .focus()
      .extendMarkRange('link')
      .setLink({ href: url })
      .run();
  };

  const removeLink = () => {
    editor.chain().focus().unsetLink().run();
  };

  const insertTable = () => {
    editor
      .chain()
      .focus()
      .insertTable({
        rows: 3,
        cols: 3,
        withHeaderRow: true,
      })
      .run();
  };

  const addImageByUrl = () => {
    const enteredUrl = window.prompt(
      'Введите прямой URL изображения:',
      'https://',
    );

    if (enteredUrl === null) return;

    const url = enteredUrl.trim();

    if (!/^https?:\/\//i.test(url)) {
      window.alert('Адрес изображения должен начинаться с http:// или https://.');
      return;
    }

    editor
      .chain()
      .focus()
      .setImage({
        src: url,
        alt: 'Иллюстрация к теме',
      })
      .run();
  };

  return (
    <section style={wrapperStyle}>
      <div style={toolbarStyle}>
        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().setParagraph().run()}
          style={toolbarButtonStyle}
        >
          Обычный текст
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('heading', { level: 1 }) ? activeButtonStyle : {}),
          }}
        >
          Заголовок 1
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('heading', { level: 2 }) ? activeButtonStyle : {}),
          }}
        >
          Заголовок 2
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('heading', { level: 3 }) ? activeButtonStyle : {}),
          }}
        >
          Заголовок 3
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleBold().run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('bold') ? activeButtonStyle : {}),
          }}
        >
          <strong>Жирный</strong>
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('italic') ? activeButtonStyle : {}),
          }}
        >
          <em>Курсив</em>
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('underline') ? activeButtonStyle : {}),
          }}
        >
          <u>Подчёркнутый</u>
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleStrike().run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('strike') ? activeButtonStyle : {}),
          }}
        >
          Зачёркнутый
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('bulletList') ? activeButtonStyle : {}),
          }}
        >
          • Список
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('orderedList') ? activeButtonStyle : {}),
          }}
        >
          1. Список
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('blockquote') ? activeButtonStyle : {}),
          }}
        >
          Цитата
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().setTextAlign('left').run()}
          style={toolbarButtonStyle}
        >
          По левому краю
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().setTextAlign('center').run()}
          style={toolbarButtonStyle}
        >
          По центру
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().setTextAlign('right').run()}
          style={toolbarButtonStyle}
        >
          По правому краю
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().setTextAlign('justify').run()}
          style={toolbarButtonStyle}
        >
          По ширине
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={insertLink}
          style={{
            ...toolbarButtonStyle,
            ...(editor.isActive('link') ? activeButtonStyle : {}),
          }}
        >
          Добавить ссылку
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={removeLink}
          style={toolbarButtonStyle}
        >
          Убрать ссылку
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={insertTable}
          style={toolbarButtonStyle}
        >
          Вставить таблицу
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().addRowAfter().run()}
          disabled={!editor.isActive('table')}
          style={toolbarButtonStyle}
        >
          Добавить строку
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().addColumnAfter().run()}
          disabled={!editor.isActive('table')}
          style={toolbarButtonStyle}
        >
          Добавить столбец
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().deleteRow().run()}
          disabled={!editor.isActive('table')}
          style={toolbarButtonStyle}
        >
          Удалить строку
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().deleteColumn().run()}
          disabled={!editor.isActive('table')}
          style={toolbarButtonStyle}
        >
          Удалить столбец
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().deleteTable().run()}
          disabled={!editor.isActive('table')}
          style={toolbarButtonStyle}
        >
          Удалить таблицу
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={addImageByUrl}
          style={toolbarButtonStyle}
        >
          Добавить изображение по URL
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().undo().run()}
          style={toolbarButtonStyle}
        >
          Отменить
        </button>

        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus().redo().run()}
          style={toolbarButtonStyle}
        >
          Повторить
        </button>
      </div>

      <EditorContent editor={editor} />

      <style>
        {`
          .rich-text-editor-content {
            min-height: 420px;
            padding: 16px;
            outline: none;
            color: #374151;
            font: 15px/1.7 Arial, sans-serif;
            overflow-wrap: anywhere;
          }

          .rich-text-editor-content p {
            margin: 0 0 12px;
          }

          .rich-text-editor-content h1,
          .rich-text-editor-content h2,
          .rich-text-editor-content h3 {
            line-height: 1.35;
            margin: 20px 0 10px;
          }

          .rich-text-editor-content ul,
          .rich-text-editor-content ol {
            padding-left: 28px;
          }

          .rich-text-editor-content blockquote {
            border-left: 4px solid #93c5fd;
            color: #4b5563;
            margin: 12px 0;
            padding-left: 14px;
          }

          .rich-text-editor-content table {
            border-collapse: collapse;
            table-layout: fixed;
            width: 100%;
            margin: 14px 0;
            overflow: hidden;
          }

          .rich-text-editor-content th,
          .rich-text-editor-content td {
            border: 1px solid #9ca3af;
            min-width: 60px;
            padding: 8px;
            vertical-align: top;
          }

          .rich-text-editor-content th {
            background: #e5e7eb;
            font-weight: 700;
          }

          .rich-text-editor-content img {
            display: block;
            height: auto;
            margin: 12px auto;
            max-height: 420px;
            max-width: 100%;
          }

          .rich-text-editor-content a {
            color: #2563eb;
            text-decoration: underline;
          }

          .rich-text-editor-content p.is-editor-empty:first-child::before {
            color: #9ca3af;
            content: attr(data-placeholder);
            float: left;
            height: 0;
            pointer-events: none;
          }
        `}
      </style>
    </section>
  );
}

const wrapperStyle = {
  border: '1px solid #d1d5db',
  borderRadius: '6px',
  background: '#fff',
  overflow: 'hidden',
};

const toolbarStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: '6px',
  padding: '8px',
  borderBottom: '1px solid #d1d5db',
  background: '#f3f4f6',
};

const toolbarButtonStyle = {
  padding: '7px 9px',
  border: '1px solid #d1d5db',
  borderRadius: '5px',
  background: '#fff',
  color: '#374151',
  cursor: 'pointer',
  font: '13px Arial, sans-serif',
};

const activeButtonStyle = {
  borderColor: '#2563eb',
  background: '#dbeafe',
  color: '#1d4ed8',
};

const loadingStyle = {
  color: '#6b7280',
};

export default RichTextEditor;
