import React, { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { PetSpriteCanvas } from '../components/PetSpriteCanvas';
import { useRedQueen } from '../context/RedQueenContext';
import type { PetAnimationState } from '../core/types';
import { gateway } from '../services/gatewayClient';

const ANIM_STATES: PetAnimationState[] = ['idle', 'walk', 'think', 'tool', 'celebrate', 'sleep'];

export const PetScreen: React.FC = () => {
  const { data, petAnimState, setPetAnimState, refresh, showToast } = useRedQueen();
  const [hatchPrompt, setHatchPrompt] = useState('');
  const [hatching, setHatching] = useState(false);

  const pets = data?.pets ?? [];
  const activePet = pets.find((p) => p.slug === data?.activePetSlug) ?? pets[0];

  const selectPet = async (slug: string) => {
    try {
      await gateway.rpc('pet.select', { slug });
      await refresh();
      showToast(`Activated companion ${slug}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to switch companion');
    }
  };

  const updateScale = async (scale: number) => {
    try {
      await gateway.rpc('pet.scale', { scale });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Scale failed');
    }
  };

  const toggleEnabled = async () => {
    if (!activePet) return;
    try {
      await gateway.rpc('pet.disable', { enabled: !activePet.enabled });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Toggle failed');
    }
  };

  const handleHatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hatchPrompt.trim()) return;
    setHatching(true);
    try {
      const res = await gateway.rest<{ pet: { name: string } }>('/api/pet/hatch', {
        method: 'POST',
        body: JSON.stringify({ prompt: hatchPrompt.trim() }),
      });
      setHatchPrompt('');
      await refresh();
      setPetAnimState('celebrate');
      showToast(`Hatched ${res.pet.name}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Hatch failed');
    } finally {
      setHatching(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Petdex Companion"
        subtitle={activePet ? `${activePet.name} · ${activePet.species} · ${activePet.mood}` : 'Sprite companions'}
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {activePet && (
            <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-6 flex flex-col md:flex-row items-center gap-6">
              <div className="w-40 h-40 rounded-2xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] flex items-center justify-center shrink-0">
                <PetSpriteCanvas pet={activePet} state={petAnimState} sizePx={72} />
              </div>

              <div className="flex-1 space-y-4 w-full">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h2 className="font-display text-xl font-semibold">{activePet.name}</h2>
                    <p className="text-xs text-[var(--rq-on-surface-variant)]">
                      {activePet.species} · Mood: {activePet.mood}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleEnabled}
                    className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-medium ${
                      activePet.enabled
                        ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)] text-[var(--rq-primary)]'
                        : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                    }`}
                  >
                    {activePet.enabled ? 'Visible in Chat' : 'Hidden'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs text-[var(--rq-on-surface-variant)]">Animation Preview State</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ANIM_STATES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setPetAnimState(st)}
                        className={`px-3 py-1.5 rounded-xl border text-xs capitalize ${
                          petAnimState === st
                            ? 'border-[var(--rq-primary)] bg-[var(--rq-primary)] text-[var(--rq-on-primary)] font-medium'
                            : 'border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-[var(--rq-on-surface-variant)] tabular-nums">
                    <span>Sprite Scale</span>
                    <span>{(activePet.scale || 1).toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.1}
                    value={activePet.scale || 1}
                    onChange={(e) => updateScale(Number(e.target.value))}
                    className="w-full accent-[var(--rq-primary)]"
                  />
                </div>
              </div>
            </section>
          )}

          {/* Hatch New Companion via Gemini */}
          <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--rq-primary)]" />
              <h2 className="font-display text-base font-semibold">Hatch Custom Petdex Companion</h2>
            </div>
            <p className="text-xs text-[var(--rq-on-surface-variant)]">
              Describe a creature archetype to synthesize palette traits, species metadata, and pixel-art sprite DNA.
            </p>
            <form onSubmit={handleHatch} className="flex flex-col sm:flex-row gap-2">
              <input
                value={hatchPrompt}
                onChange={(e) => setHatchPrompt(e.target.value)}
                placeholder="e.g. Obsidian crimson phoenix sentinel"
                className="flex-1 px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
              <button
                type="submit"
                disabled={hatching || !hatchPrompt.trim()}
                className="min-h-[42px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {hatching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {hatching ? 'Hatching…' : 'Hatch Companion'}
              </button>
            </form>
          </section>

          {/* Roster Gallery */}
          <section className="space-y-3">
            <h2 className="font-display text-base font-semibold">Petdex Roster ({pets.length})</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {pets.map((p) => {
                const selected = p.slug === activePet?.slug;
                return (
                  <button
                    key={p.slug}
                    type="button"
                    onClick={() => selectPet(p.slug)}
                    className={`rounded-2xl border p-4 text-left flex items-center gap-3 ${
                      selected
                        ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)]'
                        : 'border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] hover:border-[var(--rq-outline)]'
                    }`}
                  >
                    <PetSpriteCanvas pet={{ ...p, scale: 1 }} state={selected ? petAnimState : 'idle'} sizePx={40} />
                    <div className="min-w-0">
                      <div className="font-display font-semibold text-sm truncate">{p.name}</div>
                      <div className="text-xs text-[var(--rq-on-surface-variant)] truncate">{p.species}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
