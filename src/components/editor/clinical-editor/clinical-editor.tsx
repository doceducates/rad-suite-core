'use client';

import React, { useMemo, useRef } from 'react';
import { EditorContent } from '@tiptap/react';
import { ClinicalEditorProps } from './clinical-editor-types';
import { useClinicalEditor } from './use-clinical-editor';
import { ClinicalToolbarDesktop } from './clinical-toolbar-desktop';
import { ClinicalToolbarMobile } from './clinical-toolbar-mobile';
import { ClinicalFloatingBar } from './clinical-floating-bar';
import { ClinicalSlashMenu } from './clinical-slash-menu';
import { getClinicalSlashItems } from './clinical-slash-items';
import { ClinicalBlockHandle } from './clinical-block-handle';

export function ClinicalEditor(props: ClinicalEditorProps) {
  const {
    viewMode = 'split',
    readOnly = false,
    className = '',
    frameless = false,
    modality = 'CT',
    onAiAction,
  } = props;

  const {
    editor,
    activeSuggestion,
    slashState,
    isAiLoading,
    isFocused,
    acceptSuggestion,
    dismissSuggestion,
    closeSlashMenu,
    openSlashMenuManual,
    setIsAiLoading,
  } = useClinicalEditor(props);

  const [isContainerFocused, setIsContainerFocused] = React.useState(false);
  const showToolbar = !readOnly && (isFocused || isContainerFocused);
  const editorContainerRef = useRef<HTMLDivElement>(null);

  const handleCustomAiPrompt = async (prompt: string, selectedText: string) => {
    if (!editor) return;
    setIsAiLoading(true);
    try {
      const res = await fetch('/api/ai/edit-block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'custom',
          text: selectedText,
          modality,
          customPrompt: prompt,
        }),
      });
      const data = await res.json();
      if (data.success && data.result) {
        editor.chain().focus().insertContent(data.result).run();
      }
    } catch (err) {
      console.error('[ClinicalEditor Custom AI]', err);
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleAiAction = async (action: string) => {
    if (!editor) return;
    onAiAction?.(action);
    const selectedText = editor.state.doc.textBetween(
      editor.state.selection.from,
      editor.state.selection.to,
      ' '
    );
    const fullText = editor.getText();
    const targetText = selectedText.trim() || fullText.trim();
    if (!targetText) return;

    setIsAiLoading(true);
    try {
      const res = await fetch('/api/ai/edit-block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: action === 'impression' ? 'impression' : 'standardize',
          text: targetText,
          modality,
        }),
      });
      const data = await res.json();
      if (data.success && data.result) {
        if (selectedText.trim()) {
          editor.chain().focus().insertContent(data.result).run();
        } else {
          editor.chain().focus().setContent(data.result).run();
        }
      }
    } catch (err) {
      console.error('[ClinicalEditor AI Action]', err);
    } finally {
      setIsAiLoading(false);
    }
  };

  const slashItems = useMemo(() => {
    if (!editor) return [];
    return getClinicalSlashItems(editor, modality, handleAiAction);
  }, [editor, modality]);

  const filteredSlashItems = useMemo(() => {
    if (!slashState.query.trim()) return slashItems;
    const q = slashState.query.toLowerCase().trim();
    return slashItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtext.toLowerCase().includes(q) ||
        item.aliases?.some((a) => a.toLowerCase().includes(q)) ||
        item.group.toLowerCase().includes(q)
    );
  }, [slashItems, slashState.query]);

  const isCompact = viewMode === 'split' || viewMode === 'floating';

  if (!editor) {
    return (
      <div
        className="w-full rounded-lg border border-border bg-card/40 animate-pulse flex items-center justify-center text-xs text-muted-foreground"
        style={{ minHeight: props.minHeight || '140px' }}
      >
        Initializing Clinical Workstation Editor...
      </div>
    );
  }

  const editorContentNode = (
    <div ref={editorContainerRef} className="relative flex-1 flex flex-col min-h-0 overflow-y-auto">
      <ClinicalBlockHandle
        editor={editor}
        containerRef={editorContainerRef}
        onTriggerAiForBlock={(text) => handleCustomAiPrompt('Polish and refine this clinical block', text)}
        readOnly={readOnly}
      />
      <EditorContent editor={editor} />
      <ClinicalFloatingBar
        editor={editor}
        onCustomAiPrompt={handleCustomAiPrompt}
      />
      {slashState.isOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-transparent"
            onClick={closeSlashMenu}
          />
          <div
            className="fixed z-50 animate-in fade-in zoom-in-95 duration-75"
            style={
              slashState.coords
                ? {
                    top: `${Math.min(
                      slashState.coords.top,
                      (typeof window !== 'undefined' ? window.innerHeight : 800) - 340
                    )}px`,
                    left: `${slashState.coords.left}px`,
                  }
                : {
                    top: '25%',
                    left: '50%',
                    transform: 'translateX(-50%)',
                  }
            }
          >
            <ClinicalSlashMenu
              items={filteredSlashItems}
              command={(item) => {
                if (editor && slashState.pos.from <= slashState.pos.to) {
                  editor
                    .chain()
                    .focus()
                    .deleteRange({ from: slashState.pos.from, to: slashState.pos.to })
                    .run();
                }
                item.action(editor);
                closeSlashMenu();
              }}
              onClose={closeSlashMenu}
            />
          </div>
        </>
      )}
    </div>
  );

  if (frameless) {
    return (
      <div className={`relative w-full flex flex-col ${className}`}>
        {editorContentNode}
        <ClinicalToolbarMobile
          editor={editor}
          onOpenSlashSheet={openSlashMenuManual}
          onTriggerAiSuggestion={() => handleAiAction('standardize')}
          isAiLoading={isAiLoading}
        />
      </div>
    );
  }

  return (
    <div
      onFocus={() => setIsContainerFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsContainerFocused(false);
        }
      }}
      className={`relative rounded-lg border border-border bg-card text-card-foreground shadow-xs overflow-hidden flex flex-col focus-within:border-primary/50 transition-colors ${className}`}
    >
      {!readOnly && (
        <div
          className={`transition-all duration-200 ease-in-out overflow-hidden ${
            showToolbar
              ? 'max-h-16 opacity-100 border-b border-border'
              : 'max-h-0 opacity-0 border-b-0 pointer-events-none'
          }`}
        >
          <ClinicalToolbarDesktop
            editor={editor}
            onAiAction={handleAiAction}
            isAiLoading={isAiLoading}
            compact={isCompact}
          />
        </div>
      )}
      {editorContentNode}
      <ClinicalToolbarMobile
        editor={editor}
        onOpenSlashSheet={openSlashMenuManual}
        onTriggerAiSuggestion={() => handleAiAction('standardize')}
        isAiLoading={isAiLoading}
      />
    </div>
  );
}
