"use client";

import React, { useEffect, useRef } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Heading2,
  Heading3,
  Table as TableIcon,
  Plus,
  Trash2,
  Undo2,
  Redo2,
  Quote,
} from "lucide-react";
import { plainTextToHtml } from "@/lib/email/html-utils";

interface WysiwygEditorProps {
  html?: string;
  json?: Record<string, unknown> | null;
  onChange: (html: string, json: Record<string, unknown>) => void;
  minHeight?: string;
  readOnly?: boolean;
  label?: string;
  toolbarExtra?: React.ReactNode;
  insertToken?: { text: string; seq: number } | null;
}

const COLOR_SWATCHES = [
  { label: "Negro", hex: "#111827" },
  { label: "Naranja SHA", hex: "#F5803E" },
  { label: "Azul", hex: "#1d4ed8" },
  { label: "Verde", hex: "#15803d" },
  { label: "Rojo", hex: "#b91c1c" },
];

export const WysiwygEditor: React.FC<WysiwygEditorProps> = ({
  html = "",
  json = null,
  onChange,
  minHeight = "260px",
  readOnly = false,
  label,
  toolbarExtra,
  insertToken = null,
}) => {
  const isInternalChange = useRef(false);
  const isSettingContent = useRef(false);
  const lastSeqRef = useRef<number>(0);

  const initialContent =
    json && Array.isArray((json as { content?: unknown[] }).content)
      ? json
      : plainTextToHtml(html);

  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
      }),
      Underline,
      TextStyle,
      Color,
      TextAlign.configure({
        types: ["heading", "paragraph"],
      }),
      Table.configure({
        resizable: false,
      }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: initialContent,
    editorProps: {
      attributes: {
        class:
          "prose prose-sm max-w-none focus:outline-none px-4 py-3 text-slate-800 leading-relaxed [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_blockquote]:border-l-4 [&_blockquote]:border-[#F5803E] [&_blockquote]:pl-3 [&_blockquote]:italic",
        style: `min-height: ${minHeight};`,
      },
    },
    onUpdate: ({ editor: ed, transaction }) => {
      if (isSettingContent.current) return;
      if (!transaction.docChanged) return;
      isInternalChange.current = true;
      onChange(ed.getHTML(), ed.getJSON() as Record<string, unknown>);
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor) return;
    if (isInternalChange.current) {
      isInternalChange.current = false;
      return;
    }
    const incoming =
      json && Array.isArray((json as { content?: unknown[] }).content)
        ? json
        : plainTextToHtml(html);
    const currentHtml = editor.getHTML();
    if (typeof incoming === "string" && incoming === currentHtml) return;
    isSettingContent.current = true;
    try {
      editor.commands.setContent(incoming, { emitUpdate: false });
    } finally {
      isSettingContent.current = false;
    }
  }, [editor, html, json]);

  useEffect(() => {
    if (!editor || !insertToken || insertToken.seq === lastSeqRef.current) return;
    lastSeqRef.current = insertToken.seq;
    editor.chain().focus().insertContent(insertToken.text).run();
  }, [editor, insertToken]);

  if (!editor) {
    return (
      <div
        className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-xs text-slate-400"
        style={{ minHeight }}
      >
        Cargando editor de texto enriquecido...
      </div>
    );
  }

  const btnCls = (active: boolean) =>
    `p-1.5 rounded-lg transition-colors text-xs inline-flex items-center gap-1 ${
      active
        ? "bg-orange-100 text-[#F5803E] font-bold"
        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
    }`;

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
      {label && (
        <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-800">{label}</span>
          {toolbarExtra}
        </div>
      )}

      {!readOnly && (
        <div className="px-2 py-1.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            className={btnCls(editor.isActive("heading", { level: 2 }))}
            title="Subtítulo H2"
          >
            <Heading2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
            className={btnCls(editor.isActive("heading", { level: 3 }))}
            title="Subtítulo H3"
          >
            <Heading3 className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-slate-200 mx-0.5" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={btnCls(editor.isActive("bold"))}
            title="Negrita"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={btnCls(editor.isActive("italic"))}
            title="Cursiva"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            className={btnCls(editor.isActive("underline"))}
            title="Subrayado"
          >
            <UnderlineIcon className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-slate-200 mx-0.5" />

          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign("left").run()}
            className={btnCls(editor.isActive({ textAlign: "left" }))}
            title="Alinear a la izquierda"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign("center").run()}
            className={btnCls(editor.isActive({ textAlign: "center" }))}
            title="Centrar"
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign("right").run()}
            className={btnCls(editor.isActive({ textAlign: "right" }))}
            title="Alinear a la derecha"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign("justify").run()}
            className={btnCls(editor.isActive({ textAlign: "justify" }))}
            title="Justificar"
          >
            <AlignJustify className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-slate-200 mx-0.5" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={btnCls(editor.isActive("bulletList"))}
            title="Lista con viñetas"
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={btnCls(editor.isActive("orderedList"))}
            title="Lista numerada"
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            className={btnCls(editor.isActive("blockquote"))}
            title="Nota / Criterio destacado"
          >
            <Quote className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-slate-200 mx-0.5" />

          <button
            type="button"
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run()
            }
            className={btnCls(editor.isActive("table"))}
            title="Insertar tabla 3x3"
          >
            <TableIcon className="w-3.5 h-3.5" />
          </button>
          {editor.isActive("table") && (
            <>
              <button
                type="button"
                onClick={() => editor.chain().focus().addRowAfter().run()}
                className={btnCls(false)}
                title="Agregar fila"
              >
                <Plus className="w-3 h-3" />
                <span>Fila</span>
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().addColumnAfter().run()}
                className={btnCls(false)}
                title="Agregar columna"
              >
                <Plus className="w-3 h-3" />
                <span>Col</span>
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().deleteTable().run()}
                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                title="Eliminar tabla"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <span className="w-px h-4 bg-slate-200 mx-0.5" />

          <div className="flex items-center gap-1 px-1">
            {COLOR_SWATCHES.map((sw) => (
              <button
                key={sw.hex}
                type="button"
                onClick={() => editor.chain().focus().setColor(sw.hex).run()}
                className="w-3.5 h-3.5 rounded-full border border-slate-300 transition-transform hover:scale-125"
                style={{ backgroundColor: sw.hex }}
                title={`Color: ${sw.label}`}
              />
            ))}
          </div>

          <div className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => editor.chain().focus().undo().run()}
              disabled={!editor.can().undo()}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
              title="Deshacer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().redo().run()}
              disabled={!editor.can().redo()}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
              title="Rehacer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <EditorContent editor={editor} />
    </div>
  );
};
