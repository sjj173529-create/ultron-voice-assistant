"use client";

import React, { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import type { MemoryCategory, MemoryFact } from "@/lib/types";

interface MemoryDrawerProps {
  open: boolean;
  memories: MemoryFact[];
  backend: string;
  onClose: () => void;
  onAdd: (fact: string, category: MemoryCategory) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const CATEGORIES: MemoryCategory[] = [
  "profile",
  "preference",
  "project",
  "schedule",
  "finance",
  "general",
];

export function MemoryDrawer({
  open,
  memories,
  backend,
  onClose,
  onAdd,
  onDelete,
}: MemoryDrawerProps) {
  const [fact, setFact] = useState("");
  const [category, setCategory] = useState<MemoryCategory>("profile");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fact.trim() || saving) return;
    setSaving(true);
    try {
      await onAdd(fact.trim(), category);
      setFact("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Ultron Long-Term Memory"
      onClick={onClose}
    >
      <div className="memory-drawer" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div>
            <h2 className="feed-title">Long-Term Memory Matrix</h2>
            <p
              style={{
                fontFamily: "var(--font-mono), monospace",
                fontSize: "0.7rem",
                color: "var(--text-muted)",
                marginTop: 4,
              }}
            >
              STORE: {backend.toUpperCase()} • {memories.length} FACT(S) INDEXED
            </p>
          </div>
          <button
            id="close-memory-drawer"
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close memory drawer"
          >
            <X size={18} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
        >
          <input
            id="memory-fact-input"
            type="text"
            className="composer-input"
            placeholder="Add a permanent fact about you..."
            value={fact}
            onChange={(e) => setFact(e.target.value)}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <select
              id="memory-category-select"
              className="composer-input"
              style={{ flex: 1, padding: "8px 10px", fontSize: "0.82rem" }}
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryCategory)}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c} style={{ background: "#120609" }}>
                  {c}
                </option>
              ))}
            </select>
            <button
              id="add-memory-button"
              type="submit"
              className="send-btn"
              disabled={saving || !fact.trim()}
            >
              <Plus size={15} />
              Store
            </button>
          </div>
        </form>

        <div className="memory-list">
          {memories.length === 0 ? (
            <div
              style={{
                padding: 20,
                borderRadius: 12,
                border: "1px dashed var(--border-subtle)",
                color: "var(--text-muted)",
                fontSize: "0.85rem",
                lineHeight: 1.5,
              }}
            >
              No persistent facts recorded yet. Tell Ultron something to
              remember (e.g., &ldquo;Remember that I run a tech YouTube
              channel&rdquo;) or add one above.
            </div>
          ) : (
            memories.map((item) => (
              <div key={item.id} className="memory-item">
                <div>
                  <span className="memory-cat">{item.category}</span>
                  <div className="memory-text">{item.fact}</div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Delete memory: ${item.fact}`}
                  onClick={() => void onDelete(item.id)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
