'use client';

import React, { useState } from 'react';
import { BubbleMenu, Editor } from '@tiptap/react';
import {
  Bold,
  Italic,
  Underline,
  Sparkles,
  AlertTriangle,
  ArrowRight,
  X,
} from 'lucide-react';

interface ClinicalFloatingBarProps {
  editor: Editor | null;
  onCustomAiPrompt?: (prompt: string, selectedText: string) => Promise<void>;
}

export function ClinicalFloatingBar({
  editor,
  onCustomAiPrompt,
}: ClinicalFloatingBarProps) {
  const [isPromptOpen, setIsPromptOpen] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [loading, setLoading] = useState(false);

  if (!editor) return null;

  const handleApplyAi = async (promptText: string) => {
    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, ' ');
    if (!selectedText.trim()) return;

    setLoading(true);
    try {
      await onCustomAiPrompt?.(promptText, selectedText);
      setIsPromptOpen(false);
      setCustomPrompt('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <BubbleMenu
      editor={editor}
      tippyOptions={{ duration: 150, placement: 'top-start' }}
      className="bg-card text-card-foreground border border-border shadow-xl rounded-lg p-1 flex flex-col gap-1 z-50 animate-in fade-in zoom-in-95 duration-100"
    >
      {!isPromptOpen ? (
        <div className="flex items-center gap-0.5 text-xs">
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={`p-1.5 rounded hover:bg-muted ${
              editor.isActive('bold') ? 'bg-primary/20 text-primary' : 'text-muted-foreground'
            }`}
            title="Bold"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={`p-1.5 rounded hover:bg-muted ${
              editor.isActive('italic') ? 'bg-primary/20 text-primary' : 'text-muted-foreground'
            }`}
            title="Italic"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            className={`p-1.5 rounded hover:bg-muted ${
              editor.isActive('underline') ? 'bg-primary/20 text-primary' : 'text-muted-foreground'
            }`}
            title="Underline"
          >
            <Underline className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (editor.isActive('highlight', { color: '#fecaca' })) {
                editor.chain().focus().unsetHighlight().run();
              } else {
                editor.chain().focus().setHighlight({ color: '#fecaca' }).run();
              }
            }}
            className="p-1.5 rounded hover:bg-muted text-rose-500"
            title="Critical Alert"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-border/60 mx-1" />

          <button
            type="button"
            onClick={() => setIsPromptOpen(true)}
            className="px-2 py-1 rounded bg-primary/15 text-primary hover:bg-primary/25 flex items-center gap-1 font-semibold text-[11px] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Edit (Cmd+K)</span>
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 p-1 w-72 text-xs">
          <div className="flex items-center gap-1">
            <input
              type="text"
              autoFocus
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyAi(customPrompt || 'Refine and polish');
                } else if (e.key === 'Escape') {
                  setIsPromptOpen(false);
                }
              }}
              placeholder="Ask AI to rephrase, fix laterality..."
              className="flex-1 px-2 py-1 text-xs rounded border border-border bg-muted/40 focus:outline-none focus:border-primary text-foreground"
            />
            <button
              type="button"
              onClick={() => handleApplyAi(customPrompt || 'Refine and polish')}
              disabled={loading}
              className="p-1.5 rounded bg-primary text-on-primary hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setIsPromptOpen(false)}
              className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="flex items-center gap-1 flex-wrap text-[10px]">
            <button
              type="button"
              onClick={() => handleApplyAi('Standardize measurements into mm and polish')}
              className="px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Standardize mm
            </button>
            <button
              type="button"
              onClick={() => handleApplyAi('Verify and enforce anatomical laterality consistency')}
              className="px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Laterality
            </button>
            <button
              type="button"
              onClick={() => handleApplyAi('Make objective and concise')}
              className="px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Concise
            </button>
            <button
              type="button"
              onClick={() => handleApplyAi('Provide a prioritized differential diagnosis (DDx) with key distinguishing radiological features')}
              className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25 cursor-pointer font-medium"
            >
              Suggest DDx
            </button>
          </div>
        </div>
      )}
    </BubbleMenu>
  );
}
