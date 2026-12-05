"use client";

import { useState } from "react";
import { SimilarTagsDialog } from "@/components/SimilarTagsDialog";

// Choix et création de tags, partagé par le formulaire de tâche et celui
// d'un événement cadeaux. Les cases cochées sont soumises sous le nom
// "tags" ; `onChange` sert aux formulaires qui composent eux-mêmes leur envoi.

// Distance d'édition (Levenshtein) entre deux tags, pour repérer une
// orthographe proche ("boulot" / "boulto", "vacance" / "vacances") à la
// création d'un nouveau tag — voir addNewTag ci-dessous.
function levenshteinDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp: number[][] = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = 0; i < rows; i++) dp[i][0] = i;
  for (let j = 0; j < cols; j++) dp[0][j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[rows - 1][cols - 1];
}

// Seuil toléré selon la longueur du plus court des deux tags comparés : 1
// caractère d'écart pour un tag court (où un seul caractère change déjà
// beaucoup le mot), 2 pour un tag plus long (faute de frappe, pluriel...).
function closeTagThreshold(len: number): number {
  return len <= 4 ? 1 : 2;
}

// Renvoie les tags existants à distance tolérée de `name` (faute de frappe,
// pluriel...), les plus proches d'abord — peut y en avoir plusieurs (ex :
// "vacance", "vacances" et "vacances2024" tous proches de "vacanse").
// Plafonné à 5 pour ne pas proposer une liste sans fin.
function findCloseTags(name: string, existing: string[]): string[] {
  return existing
    .filter((candidate) => candidate !== name)
    .map((candidate) => ({ candidate, distance: levenshteinDistance(name, candidate) }))
    .filter(({ candidate, distance }) => distance <= closeTagThreshold(Math.min(name.length, candidate.length)))
    .sort((a, b) => a.distance - b.distance || a.candidate.localeCompare(b.candidate))
    .slice(0, 5)
    .map(({ candidate }) => candidate);
}

export function TagPicker({
  allTags,
  defaultSelected,
  onChange,
}: {
  allTags: string[];
  defaultSelected: string[];
  onChange?: (names: string[]) => void;
}) {
  // Tag(s) proche(s) détecté(s) à la création d'un nouveau tag (voir
  // addNewTag) : `input` est ce que l'utilisateur a tapé, `matches` les tags
  // existants les plus proches, proposés avant de créer un quasi-doublon.
  const [similarTagPrompt, setSimilarTagPrompt] = useState<{ input: string; matches: string[] } | null>(null);
  const [tagOptions, setTagOptions] = useState(() =>
    Array.from(new Set([...allTags, ...defaultSelected])).sort((a, b) => a.localeCompare(b))
  );
  const [selectedTags, setSelectedTags] = useState(() => new Set(defaultSelected));
  const [newTag, setNewTag] = useState("");

  function select(next: Set<string>) {
    setSelectedTags(next);
    onChange?.(Array.from(next));
  }

  function toggleTag(name: string) {
    const next = new Set(selectedTags);
    if (!next.delete(name)) next.add(name);
    select(next);
  }

  function createNewTag(name: string) {
    if (!tagOptions.includes(name)) {
      setTagOptions((prev) => [...prev, name].sort((a, b) => a.localeCompare(b)));
    }
    select(new Set(selectedTags).add(name));
    setNewTag("");
  }

  function addNewTag() {
    // Le # est déjà ajouté à l'affichage (juste en dessous) : on le retire
    // si l'utilisateur l'a tapé lui-même, pour ne pas se retrouver avec un
    // tag "##montag".
    const name = newTag.trim().replace(/^#+/, "").trim().toLowerCase();
    if (!name) return;
    // Tag déjà existant (nom exact) : on le sélectionne simplement, pas de
    // doublon possible (voir aussi upsertTagIds côté serveur).
    if (tagOptions.includes(name)) {
      createNewTag(name);
      return;
    }
    // Orthographe proche d'un ou plusieurs tags existants : on prévient
    // avant de créer un quasi-doublon, plutôt que de laisser la liste
    // s'éparpiller.
    const close = findCloseTags(name, tagOptions);
    if (close.length > 0) {
      setSimilarTagPrompt({ input: name, matches: close });
      return;
    }
    createNewTag(name);
  }

  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {tagOptions.map((name) => (
          <label key={name} className="cursor-pointer">
            <input
              type="checkbox"
              name="tags"
              value={name}
              checked={selectedTags.has(name)}
              onChange={() => toggleTag(name)}
              className="peer sr-only"
            />
            <span className="inline-flex items-center rounded-full border border-line bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-ink-muted peer-checked:border-brand peer-checked:bg-brand peer-checked:text-white">
              #{name}
            </span>
          </label>
        ))}
      </div>
      <div className="mt-2 flex items-start gap-2">
        <input
          type="text"
          value={newTag}
          onChange={(e) => setNewTag(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addNewTag();
            }
          }}
          placeholder="Nouveau tag..."
          aria-label="Nouveau tag"
          className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2.5 text-[13.5px] font-normal outline-none focus:border-brand"
        />
        {/* Ajout secondaire dans un champ composite → variante « contour »
            (audit UX INC-2) ; les ajouts principaux (commentaire,
            checklist) sont eux en bouton plein. */}
        <button
          type="button"
          onClick={addNewTag}
          className="shrink-0 rounded-xl border border-line bg-surface px-4 py-2.5 text-[13px] font-bold text-ink-muted"
        >
          Ajouter
        </button>
      </div>

      <SimilarTagsDialog
        open={similarTagPrompt !== null}
        input={similarTagPrompt?.input ?? ""}
        matches={similarTagPrompt?.matches ?? []}
        onUseTag={(name) => {
          createNewTag(name);
          setSimilarTagPrompt(null);
        }}
        onCreateAnyway={() => {
          if (similarTagPrompt) createNewTag(similarTagPrompt.input);
          setSimilarTagPrompt(null);
        }}
        onCancel={() => setSimilarTagPrompt(null)}
      />
    </>
  );
}
