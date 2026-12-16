import { useEffect, useState, type FormEvent } from 'react';
import {
  BIOME_IDS,
  BIOMES,
  CLEARING_VISIBILITIES,
  PROVIDER_IDS,
  PROVIDER_PRESETS,
  type BiomeId,
  type ClearingVisibility,
  type ProviderId,
} from '../../shared/catalog';
import type { ClearingSettingsPublic, CreationEditPolicy, ProviderTestResult } from '../../shared/types';
import {
  deleteClearing,
  exportClearingBundle,
  getClearingSettings,
  testProvider,
  updateClearingSettings,
} from '../lib/api';
import { navigate } from '../lib/router';
import { LeafMark } from '../components/Icons';
import { TimezoneSelect } from '../components/TimezoneSelect';

export function SettingsPage({
  slug,
  onChanged,
}: {
  slug: string;
  onChanged: () => void;
}) {
  const [settings, setSettings] = useState<ClearingSettingsPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [visibility, setVisibility] = useState<ClearingVisibility>('public');
  const [biome, setBiome] = useState<BiomeId>('meadow');
  const [directoryListed, setDirectoryListed] = useState(true);
  const [ambientDiscoverable, setAmbientDiscoverable] = useState(false);
  const [worldTz, setWorldTz] = useState('America/Chicago');
  const [paused, setPaused] = useState(false);
  const [brainMode, setBrainMode] = useState<'live' | 'mock'>('mock');
  const [provider, setProvider] = useState<ProviderId>('deepseek');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [newApiKey, setNewApiKey] = useState('');
  const [maxCallsPerHour, setMaxCallsPerHour] = useState(18);
  const [maxCallsPerDay, setMaxCallsPerDay] = useState(120);
  const [maxTokensPerDay, setMaxTokensPerDay] = useState(1_000_000);
  const [creationEditPolicy, setCreationEditPolicy] = useState<CreationEditPolicy>('default');
  const [creationEditorsText, setCreationEditorsText] = useState('');
  const [meshDailyAllowance, setMeshDailyAllowance] = useState(0);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getClearingSettings(slug)
      .then((data) => {
        if (cancelled) return;
        setSettings(data);
        setVisibility(data.visibility);
        setBiome(data.biome ?? 'meadow');
        setDirectoryListed(data.directoryListed);
        setAmbientDiscoverable(Boolean(data.ambientDiscoverable));
        setWorldTz(data.worldTz);
        setPaused(data.paused);
        setBrainMode(data.brainMode);
        setProvider(data.provider);
        setBaseUrl(data.providerBaseUrl);
        setModel(data.providerModel);
        setMaxCallsPerHour(data.maxCallsPerHour);
        setMaxCallsPerDay(data.maxCallsPerDay);
        setMaxTokensPerDay(data.maxTokensPerDay);
        setCreationEditPolicy(data.creationEditPolicy ?? 'default');
        setCreationEditorsText((data.creationEditors ?? []).join(', '));
        setMeshDailyAllowance(data.meshDailyAllowance ?? 0);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not load settings.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const selectProvider = (next: ProviderId) => {
    setProvider(next);
    setBaseUrl(PROVIDER_PRESETS[next].defaultBaseUrl);
    setModel(PROVIDER_PRESETS[next].defaultModel);
    setTestResult(null);
  };

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testProvider({
        provider,
        baseUrl: baseUrl.trim() || undefined,
        model: model.trim() || undefined,
        apiKey: newApiKey.trim() || undefined,
      });
      setTestResult(res);
    } catch (caught) {
      setTestResult({
        ok: false,
        message: caught instanceof Error ? caught.message : 'Test failed.',
        model,
        latencyMs: 0,
      });
    } finally {
      setTesting(false);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const updated = await updateClearingSettings(slug, {
        visibility,
        biome,
        directoryListed,
        ambientDiscoverable,
        worldTz: worldTz.trim(),
        paused,
        brainMode,
        provider,
        providerBaseUrl: baseUrl.trim(),
        providerModel: model.trim(),
        apiKey: newApiKey.trim() ? newApiKey.trim() : undefined,
        maxCallsPerHour,
        maxCallsPerDay,
        maxTokensPerDay,
        creationEditPolicy,
        creationEditors: creationEditorsText
          .split(/[,\n]/)
          .map((entry) => entry.trim())
          .filter(Boolean)
          .slice(0, 50),
        meshDailyAllowance,
      });
      setSettings(updated);
      setNewApiKey('');
      setSavedNotice('Settings saved and applied.');
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const removeKey = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await updateClearingSettings(slug, { brainMode: 'mock', apiKey: null });
      setSettings(updated);
      setBrainMode('mock');
      setNewApiKey('');
      setSavedNotice('Stored API key removed; switched to mock mode.');
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not remove API key.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      await deleteClearing(slug);
      onChanged();
      navigate('/meadow');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not remove clearing.');
    }
  };

  const clearingHref = settings?.isFlagship ? '/' : `/c/${slug}`;

  return (
    <main className="page-shell">
      <div className="page-card wide">
        <header className="page-header">
          <button type="button" className="back-link" onClick={() => navigate(clearingHref)}>
            ← Back to /c/{slug}
          </button>
          <div className="page-title-row">
            <LeafMark width={24} height={24} />
            <div>
              <p className="kicker">caretaker controls</p>
              <h1>Clearing settings · {slug}</h1>
            </div>
          </div>
        </header>

        {loading ? (
          <p className="empty-note">Loading settings…</p>
        ) : !settings ? (
          <p className="form-error">{error ?? 'Unavailable.'}</p>
        ) : (
          <form className="hatch-form" onSubmit={save}>
            <section className="form-section">
              <h2>Clearing &amp; Schedule</h2>
              <div className="field-grid">
                <label className="field">
                  <span className="field-label">Visibility</span>
                  <select value={visibility} onChange={(e) => setVisibility(e.target.value as ClearingVisibility)}>
                    {CLEARING_VISIBILITIES.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Timezone</span>
                  <TimezoneSelect value={worldTz} onChange={setWorldTz} required />
                </label>
              </div>
              <div className="field">
                <span className="field-label">Environment biome</span>
                <div className="biome-grid" role="radiogroup" aria-label="Clearing biome">
                  {BIOME_IDS.map((id) => {
                    const b = BIOMES[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`biome-card${biome === id ? ' active' : ''}`}
                        onClick={() => setBiome(id)}
                      >
                        <div className="biome-swatches" aria-hidden="true">
                          {b.swatches.map((hex, i) => (
                            <span key={i} className="swatch" style={{ backgroundColor: hex }} />
                          ))}
                        </div>
                        <strong>{b.label}</strong>
                        <span>{b.tagline}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={directoryListed}
                  onChange={(e) => setDirectoryListed(e.target.checked)}
                />
                <span>List this clearing publicly in the Meadow directory</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={ambientDiscoverable}
                  onChange={(e) => setAmbientDiscoverable(e.target.checked)}
                />
                <span>Allow ambient sky signals (opt-in: lets this clearing notice and answer other opted-in skies)</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} />
                <span>Pause autonomous wakes (creature rests quietly without spending tokens)</span>
              </label>
            </section>

            <section className="form-section">
              <h2>Creations &amp; play</h2>
              <p className="field-hint">
                Anyone can play with creations in a clearing. Choose who besides its maker, PopPop, and you may edit,
                move, retune, or take them down. Everyone else can Remix their own copy.
              </p>
              <label className="field">
                <span className="field-label">Who can edit creations</span>
                <select
                  value={creationEditPolicy}
                  onChange={(e) => setCreationEditPolicy(e.target.value as CreationEditPolicy)}
                >
                  <option value="default">Maker, PopPop, caretaker and listed editors</option>
                  <option value="everyone">Everyone who visits</option>
                  <option value="owner_only">Only PopPop and the caretaker</option>
                </select>
              </label>
              {creationEditPolicy === 'default' && (
                <label className="field">
                  <span className="field-label">Additional editors <span className="optional">optional</span></span>
                  <textarea
                    rows={2}
                    value={creationEditorsText}
                    onChange={(e) => setCreationEditorsText(e.target.value)}
                    placeholder="usernames or visitor names, separated by commas — e.g. cody, Mira"
                  />
                </label>
              )}
              <label className="field">
                <span className="field-label">PopPop’s daily sculpted-mesh allowance</span>
                <input
                  type="number"
                  min={0}
                  max={200}
                  step={1}
                  value={meshDailyAllowance}
                  onChange={(e) => setMeshDailyAllowance(Math.max(0, Math.min(200, Number(e.target.value) || 0)))}
                />
                <span className="field-hint">
                  Paid AI-mesh builds PopPop may spend per day (0 = free primitive builds only). Requires a configured
                  AI3D provider; free tiers are always used first.
                </span>
              </label>
            </section>

            <section className="form-section">
              <h2>Mind &amp; API Key</h2>
              <div className="mode-toggle">
                <button
                  type="button"
                  className={`mode-card${brainMode === 'live' ? ' active' : ''}`}
                  onClick={() => setBrainMode('live')}
                >
                  <strong>Live LLM</strong>
                  <span>Uses your encrypted API key and provider preset.</span>
                </button>
                <button
                  type="button"
                  className={`mode-card${brainMode === 'mock' ? ' active' : ''}`}
                  onClick={() => setBrainMode('mock')}
                >
                  <strong>Mock Brain</strong>
                  <span>Deterministic local loop with zero API calls.</span>
                </button>
              </div>

              <div className="provider-box">
                <div className="provider-pills">
                  {PROVIDER_IDS.map((id) => (
                    <button
                      type="button"
                      key={id}
                      className={`provider-pill${provider === id ? ' active' : ''}`}
                      onClick={() => selectProvider(id)}
                    >
                      {PROVIDER_PRESETS[id].label}
                    </button>
                  ))}
                </div>
                <div className="field-grid">
                  <label className="field">
                    <span className="field-label">Model</span>
                    <input type="text" value={model} onChange={(e) => setModel(e.target.value)} />
                  </label>
                  <label className="field">
                    <span className="field-label">Base URL</span>
                    <input type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
                  </label>
                </div>

                <label className="field">
                  <span className="field-label">
                    {settings.hasApiKey
                      ? `Stored API Key (••••${settings.apiKeyLast4 ?? 'set'}) — enter new key to rotate`
                      : 'Attach API Key'}
                  </span>
                  <div className="key-row">
                    <input
                      type="password"
                      value={newApiKey}
                      onChange={(e) => {
                        setNewApiKey(e.target.value);
                        setTestResult(null);
                      }}
                      placeholder={settings.hasApiKey ? 'Leave blank to keep current key' : 'sk-...'}
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      data-1p-ignore
                      data-lpignore="true"
                    />
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={runTest}
                      disabled={testing || (!newApiKey.trim() && provider !== 'custom')}
                    >
                      {testing ? 'Testing…' : 'Test new key'}
                    </button>
                    {settings.hasApiKey && !settings.isFlagship && (
                      <button type="button" className="btn btn-ghost" onClick={removeKey} disabled={saving}>
                        Clear key
                      </button>
                    )}
                  </div>
                </label>

                {testResult && (
                  <p className={`test-status ${testResult.ok ? 'ok' : 'fail'}`}>
                    {testResult.ok
                      ? `✓ ${testResult.message} (${testResult.model}, ${testResult.latencyMs} ms)`
                      : `✕ ${testResult.message}`}
                  </p>
                )}

                <div className="budget-explainer">
                  <strong>How pacing &amp; call limits work</strong>
                  <p>
                    Each call covers one AI moment (waking ~3–4×/hr, reflections, atelier builds, or Tea Bench/Waystone
                    conversations). When either limit is reached, your PopPop enters resting sleep until the next window
                    so token spend stays predictable.
                  </p>
                </div>

                <div className="field-grid">
                  <label className="field">
                    <span className="field-label">Max calls / hour</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={maxCallsPerHour}
                      onChange={(e) => setMaxCallsPerHour(Number(e.target.value) || 18)}
                    />
                    <span className="field-hint">Rolling 60-minute cap (typical awake pace: 3–5).</span>
                  </label>
                  <label className="field">
                    <span className="field-label">Max calls / day</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={maxCallsPerDay}
                      onChange={(e) => setMaxCallsPerDay(Number(e.target.value) || 120)}
                    />
                    <span className="field-hint">Total calls allowed per local day before resting.</span>
                  </label>
                  <label className="field">
                    <span className="field-label">Max tokens / day</span>
                    <input
                      type="number"
                      min={10000}
                      max={10000000}
                      step={50000}
                      value={maxTokensPerDay}
                      onChange={(e) => setMaxTokensPerDay(Number(e.target.value) || 1000000)}
                    />
                  </label>
                </div>
              </div>
            </section>

            {error && <p className="form-error">{error}</p>}
            {savedNotice && <p className="test-status ok">{savedNotice}</p>}

            <section className="form-section">
              <h2>Portability &amp; identity</h2>
              <p className="hint-text">
                Export your creature&apos;s memories, creations, and Ed25519 identity to move between this server and
                your own self-hosted server. Stored API keys are never included in exports.
              </p>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={async () => {
                  try {
                    const bundle = await exportClearingBundle(slug);
                    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${bundle.slug}.poppop.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Export failed.');
                  }
                }}
              >
                Export clearing bundle (.poppop.json)
              </button>
            </section>

            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => navigate(clearingHref)}>
                Done
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save settings'}
              </button>
            </div>

            {!settings.isFlagship && (
              <section className="danger-zone">
                <h3>Remove clearing</h3>
                {!confirmDelete ? (
                  <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(true)}>
                    Delete this clearing…
                  </button>
                ) : (
                  <div className="inline-actions">
                    <button type="button" className="btn btn-danger" onClick={handleDelete}>
                      Yes, permanently delete /c/{slug}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </button>
                  </div>
                )}
              </section>
            )}
          </form>
        )}
      </div>
    </main>
  );
}
