import { useState, useRef, FormEvent } from 'react';

interface ScanFormProps {
  onSubmit: (seedUrl: string, maxPages: number, maxDepth: number) => void;
  loading: boolean;
}

export default function ScanForm({ onSubmit, loading }: ScanFormProps) {
  const [seedUrl, setSeedUrl] = useState('');
  const [maxPages, setMaxPages] = useState(25);
  const [maxDepth, setMaxDepth] = useState(2);
  const [urlError, setUrlError] = useState<string | null>(null);
  const seedUrlRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = seedUrl.trim();
    let valid = false;
    try {
      const parsed = new URL(trimmed);
      valid = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      valid = false;
    }

    if (!valid) {
      setUrlError('Please enter a valid http:// or https:// URL.');
      seedUrlRef.current?.focus();
      return;
    }

    setUrlError(null);
    onSubmit(trimmed, maxPages, maxDepth);
  };

  return (
    <div
      style={{
        background: 'white',
        padding: '30px',
        borderRadius: '8px',
        boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
        marginBottom: '20px',
      }}
    >
      <h2 style={{ marginBottom: '20px', color: '#2c3e50' }}>Start New Scan</h2>
      <form onSubmit={handleSubmit} noValidate>
        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend className="sr-only">Scan configuration</legend>
          <div style={{ marginBottom: '20px' }}>
            <label htmlFor="seedUrl" style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>
              Seed URL *
            </label>
            <input
              ref={seedUrlRef}
              id="seedUrl"
              type="url"
              value={seedUrl}
              onChange={(e) => {
                setSeedUrl(e.target.value);
                if (urlError) setUrlError(null);
              }}
              placeholder="https://example.com"
              required
              aria-required="true"
              aria-invalid={!!urlError}
              aria-describedby={urlError ? 'scan-form-url-error' : undefined}
              disabled={loading}
              style={{
                width: '100%',
                padding: '12px',
                fontSize: '16px',
                border: urlError ? '1px solid #c0392b' : '1px solid #ddd',
                borderRadius: '4px',
                boxSizing: 'border-box',
              }}
            />
            {urlError && (
              <p id="scan-form-url-error" role="alert" style={{ color: '#c0392b', fontSize: '13px', marginTop: '6px' }}>
                {urlError}
              </p>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '20px' }}>
            <div>
              <label htmlFor="maxPages" style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>
                Max Pages
              </label>
              <input
                id="maxPages"
                type="number"
                min="1"
                max="100"
                value={maxPages}
                onChange={(e) => setMaxPages(parseInt(e.target.value, 10) || 25)}
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '12px',
                  fontSize: '16px',
                  border: '1px solid #ddd',
                  borderRadius: '4px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div>
              <label htmlFor="maxDepth" style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>
                Max Depth
              </label>
              <input
                id="maxDepth"
                type="number"
                min="0"
                max="5"
                value={maxDepth}
                onChange={(e) => setMaxDepth(parseInt(e.target.value, 10) || 2)}
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '12px',
                  fontSize: '16px',
                  border: '1px solid #ddd',
                  borderRadius: '4px',
                  boxSizing: 'border-box',
                }}
              />
            </div>
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={loading || !seedUrl.trim()}
          aria-busy={loading}
          style={{
            width: '100%',
            padding: '12px',
            fontSize: '16px',
            background: loading ? '#95a5a6' : '#3498db',
            color: 'white',
            border: 'none',
            borderRadius: '4px',
            cursor: loading ? 'not-allowed' : 'pointer',
            fontWeight: 'bold',
          }}
        >
          {loading ? 'Starting Scan...' : 'Start Scan'}
        </button>
      </form>
    </div>
  );
}

