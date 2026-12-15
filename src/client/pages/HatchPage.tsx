import { useState, type FormEvent } from 'react';
import {
  CLEARING_VISIBILITIES,
  PROVIDER_IDS,
  PROVIDER_PRESETS,
  type ClearingVisibility,
  type ProviderId,
} from '../../shared/catalog';
import type { ProviderTestResult, PublicUser } from '../../shared/types';
import { hatchClearing, testProvider } from '../lib/api';
import { navigate } from '../lib/router';
import { LeafMark } from '../components/Icons';

export function HatchPage({
  user,
  deploymentMode,
  isFlagshipOnboarding,
  onRequireAuth,
  onHatched,
}: {
  user: PublicUser | null;
  deploymentMode: 'single' | 'multi';
  isFlagshipOnboarding?: boolean;
  onRequireAuth: (mode: 'login' | 'register') => void;
  onHatched: () => void;
}) {
  const defaultTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago';
  const [slug, setSlug] = useState('');
  const [worldTz, setWorldTz] = useState(defaultTz);
  const [visibility, setVisibility] = useState<ClearingVisibility>('public');
  const [whisper, setWhisper] = useState('');
  const [brainMode, setBrainMode] = useState<'live' | 'mock'>('live');
  const [provider, setProvider] = useState<ProviderId>('deepseek');
  const [baseUrl, setBaseUrl] = useState(PROVIDER_PRESETS.deepseek.defaultBaseUrl);
  const [model, setModel] = useState(PROVIDER_PRESETS.deepseek.defaultModel);
  const [apiKey, setApiKey] = useState('');
  const [maxCallsPerHour, setMaxCallsPerHour] = useState(18);
  const [maxCallsPerDay, setMaxCallsPerDay] = useState(120);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        apiKey: apiKey.trim() || undefined,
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

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) {
      onRequireAuth('register');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await hatchClearing({
        slug: slug.trim().toLowerCase(),
        worldTz: worldTz.trim(),
        visibility,
        directoryListed: visibility === 'public',
        whisper: whisper.trim() || undefined,
        brainMode,
        provider,
        providerBaseUrl: baseUrl.trim() || undefined,
        providerModel: model.trim() || undefined,
        apiKey: brainMode === 'live' ? apiKey.trim() : undefined,
        maxCallsPerHour,
        maxCallsPerDay,
      });
      onHatched();
      navigate(created.isFlagship ? '/' : `/c/${created.slug}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not hatch clearing.');
    } finally {
      setSubmitting(false);
    }
  };

  const cleanSlugPreview = slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'your-clearing';

  return (
    <main className="page-shell">
      <div className="page-card wide">
        <header className="page-header">
          {!isFlagshipOnboarding && (
            <button type="button" className="back-link" onClick={() => navigate('/')}>
              ← Back to clearing
            </button>
          )}
          <div className="page-title-row">
            <LeafMark width={24} height={24} />
            <div>
              <p className="kicker">{isFlagshipOnboarding ? 'welcome · fresh world setup' : 'a new clearing'}</p>
              <h1>{isFlagshipOnboarding ? 'Hatch your flagship PopPop' : 'Hatch your own PopPop'}</h1>
            </div>
          </div>
          <p className="page-subtitle">
            {isFlagshipOnboarding
              ? 'Create the first caretaker account (admin) and prepare the main clearing at /. Your creature chooses its own name, body, fears, and longings on its very first breath.'
              : 'You prepare the clearing and choose what kind of mind wakes inside it. The creature chooses its own name, body, fears, and longings on its very first breath.'}
          </p>
        </header>

        {deploymentMode !== 'multi' ? (
          <div className="notice-box">
            <p>
              This server is running in single-creature self-hosted mode (<code>DEPLOYMENT_MODE=single</code>). You can
              run your own PopPop on your own machine or enable multi-clearing mode in <code>.env</code>.
            </p>
          </div>
        ) : !user ? (
          <div className="notice-box">
            <p>Sign in or create a caretaker account first so your clearing and encrypted API key belong to you.</p>
            <div className="inline-actions">
              <button type="button" className="btn btn-primary" onClick={() => onRequireAuth('register')}>
                Create caretaker account
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => onRequireAuth('login')}>
                Sign in
              </button>
            </div>
          </div>
        ) : (
          <form className="hatch-form" onSubmit={submit}>
            <section className="form-section">
              <h2>1. Prepare the clearing</h2>
              <div className="field-grid">
                <label className="field">
                  <span className="field-label">Clearing address</span>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30))}
                    placeholder="moss-hollow"
                    pattern={'[a-z0-9][a-z0-9\\-]{1,28}[a-z0-9]'}
                    required
                  />
                  <span className="field-hint">
                    Lives at <code>/c/{cleanSlugPreview}</code>
                  </span>
                </label>

                <label className="field">
                  <span className="field-label">Timezone (day &amp; night cycle)</span>
                  <input type="text" value={worldTz} onChange={(e) => setWorldTz(e.target.value)} required />
                </label>
              </div>

              <div className="field-grid">
                <label className="field">
                  <span className="field-label">Visibility</span>
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as ClearingVisibility)}
                  >
                    {CLEARING_VISIBILITIES.map((v) => (
                      <option key={v} value={v}>
                        {v === 'public'
                          ? 'Public (listed in the Meadow)'
                          : v === 'unlisted'
                            ? 'Unlisted (shareable link only)'
                            : 'Private (only you)'}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span className="field-label">
                    First whisper <span className="optional">optional</span>
                  </span>
                  <input
                    type="text"
                    value={whisper}
                    onChange={(e) => setWhisper(e.target.value.slice(0, 180))}
                    placeholder="e.g. rain on tin roofs, old brass keys, quiet ponds"
                    maxLength={180}
                  />
                </label>
              </div>
            </section>

            <section className="form-section">
              <h2>2. Attach a mind</h2>
              <div className="mode-toggle" role="radiogroup" aria-label="Brain mode">
                <button
                  type="button"
                  className={`mode-card${brainMode === 'live' ? ' active' : ''}`}
                  onClick={() => setBrainMode('live')}
                >
                  <strong>Bring your own API key</strong>
                  <span>Connect DeepSeek, OpenAI, OpenRouter, or any OpenAI-compatible HTTPS model.</span>
                </button>
                <button
                  type="button"
                  className={`mode-card${brainMode === 'mock' ? ' active' : ''}`}
                  onClick={() => setBrainMode('mock')}
                >
                  <strong>Free Mock Trial</strong>
                  <span>Deterministic local mind with zero key and zero spend. Upgrade to live anytime.</span>
                </button>
              </div>

              {brainMode === 'live' && (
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
                  <p className="field-hint">{PROVIDER_PRESETS[provider].description}</p>

                  <div className="field-grid">
                    <label className="field">
                      <span className="field-label">Model</span>
                      <input
                        type="text"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        placeholder="deepseek-flash"
                        required
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Base URL</span>
                      <input
                        type="url"
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        placeholder="https://api.deepseek.com"
                        required
                      />
                    </label>
                  </div>

                  <label className="field">
                    <span className="field-label">API Key (encrypted at rest with AES-256-GCM)</span>
                    <div className="key-row">
                      <input
                        type="password"
                        value={apiKey}
                        onChange={(e) => {
                          setApiKey(e.target.value);
                          setTestResult(null);
                        }}
                        placeholder={provider === 'custom' ? 'Optional for keyless proxies' : 'sk-...'}
                        required={provider !== 'custom'}
                      />
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={runTest}
                        disabled={testing || (!apiKey.trim() && provider !== 'custom')}
                      >
                        {testing ? 'Testing…' : 'Test key'}
                      </button>
                    </div>
                  </label>

                  {testResult && (
                    <p className={`test-status ${testResult.ok ? 'ok' : 'fail'}`}>
                      {testResult.ok
                        ? `✓ ${testResult.message} (${testResult.model}, ${testResult.latencyMs} ms)`
                        : `✕ ${testResult.message}`}
                    </p>
                  )}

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
                    </label>
                  </div>
                </div>
              )}
            </section>

            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}

            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/meadow')}>
                Browse Meadow
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting || !slug.trim()}>
                {submitting ? 'Preparing clearing…' : 'Hatch PopPop'}
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
