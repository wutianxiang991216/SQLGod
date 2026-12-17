import React from 'react';
import { CONNECTION_COLOR_HEX } from '../../../shared/connectionColors';
import type { DatabaseEngine } from '../../../shared/types';

export { CONNECTION_COLOR_HEX };

export const ENGINE_META: Record<
  DatabaseEngine,
  { label: string; short: string; defaultPort?: number; color: string }
> = {
  mysql: { label: 'MySQL', short: 'My', defaultPort: 3306, color: '#00758f' },
  mariadb: { label: 'MariaDB', short: 'Ma', defaultPort: 3306, color: '#003545' },
  postgres: { label: 'PostgreSQL', short: 'PG', defaultPort: 5432, color: '#336791' },
  sqlite: { label: 'SQLite', short: 'SL', color: '#0f8b6d' },
  mssql: { label: 'SQL Server', short: 'MS', defaultPort: 1433, color: '#cc2927' },
  oracle: { label: 'Oracle', short: 'Or', defaultPort: 1521, color: '#f80000' },
  mongodb: { label: 'MongoDB', short: 'Mg', defaultPort: 27017, color: '#00684a' },
  redis: { label: 'Redis', short: 'Rd', defaultPort: 6379, color: '#dc382d' },
  elasticsearch: { label: 'Elasticsearch', short: 'ES', defaultPort: 9200, color: '#00bfb3' },
};

export const EngineIcon: React.FC<{
  engine: DatabaseEngine;
  size?: number;
  className?: string;
}> = ({ engine, size = 16, className = '' }) => {
  const meta = ENGINE_META[engine] || ENGINE_META.sqlite;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-label={meta.label}
    >
      {engine === 'mysql' && (
        <>
          <ellipse cx="12" cy="6.5" rx="7.5" ry="3" fill="#00758f" />
          <path
            d="M4.5 6.5v5c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-5"
            fill="#00758f"
            fillOpacity="0.85"
          />
          <path
            d="M4.5 11.5v5.5c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-5.5"
            fill="#f29111"
          />
          <ellipse cx="12" cy="6.5" rx="7.5" ry="3" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="0.9" />
        </>
      )}
      {engine === 'mariadb' && (
        <>
          <rect x="3" y="4" width="18" height="16" rx="4" fill="#1f4e79" />
          <path
            d="M6.5 15.5c2-4.5 4.5-6 6-6 2 0 3.2 1.8 5 1.8-.9 2-2.6 4.2-5.5 4.2H6.5z"
            fill="#c89a65"
          />
          <circle cx="13.5" cy="11.2" r="0.9" fill="#ffffff" />
        </>
      )}
      {engine === 'postgres' && (
        <>
          <rect x="3" y="3.5" width="18" height="17" rx="4" fill="#336791" />
          <path
            d="M8.5 16.5V9.8c0-2 1.5-3.3 3.5-3.3s3.5 1.3 3.5 3.3c0 1.7-.9 2.9-2.2 3.2v3.5"
            stroke="#ffffff"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <circle cx="10.5" cy="10" r="0.9" fill="#ffffff" />
          <circle cx="13.5" cy="10" r="0.9" fill="#ffffff" />
        </>
      )}
      {engine === 'sqlite' && (
        <>
          <rect x="3" y="3.5" width="18" height="17" rx="3.5" fill="#0f8b6d" />
          <path
            d="M7.5 16.5c1.5-5 5-8.5 9-9.5-1 3.2-3 6.5-6 8.5l-3 1z"
            fill="#ffffff"
            fillOpacity="0.92"
          />
          <path d="M8.5 15.5L15 9" stroke="#0f8b6d" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}
      {engine === 'mssql' && (
        <>
          <ellipse cx="12" cy="6.5" rx="7.5" ry="3" fill="#cc2927" />
          <path
            d="M4.5 6.5v11c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-11"
            fill="#b91c1c"
          />
          <path d="M4.5 12c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3" stroke="#fca5a5" strokeWidth="1.2" />
          <ellipse cx="12" cy="6.5" rx="7.5" ry="3" fill="#ef4444" />
        </>
      )}
      {engine === 'oracle' && (
        <>
          <rect x="3" y="3.5" width="18" height="17" rx="4" fill="#dc2626" />
          <rect
            x="6.5"
            y="8.5"
            width="11"
            height="7"
            rx="3.5"
            stroke="#ffffff"
            strokeWidth="2.2"
          />
        </>
      )}
      {engine === 'mongodb' && (
        <>
          <rect x="3" y="3.5" width="18" height="17" rx="4" fill="#00684a" />
          <path
            d="M12 6c2.6 2.7 3.6 5.4 3.6 7.6 0 2.4-1.5 4.2-3.6 4.9-2.1-.7-3.6-2.5-3.6-4.9C8.4 11.4 9.4 8.7 12 6z"
            fill="#00ed64"
          />
          <path d="M12 9v10" stroke="#00684a" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}
      {engine === 'redis' && (
        <>
          <path d="M12 4l8 3.6-8 3.6-8-3.6L12 4z" fill="#ef4444" />
          <path d="M4 11.6l8 3.6 8-3.6v3.2l-8 3.6-8-3.6v-3.2z" fill="#dc2626" />
          <path d="M4 16l8 3.6 8-3.6v2.6L12 22.2 4 18.6V16z" fill="#b91c1c" />
        </>
      )}
      {engine === 'elasticsearch' && (
        <>
          <rect x="3" y="3.5" width="18" height="17" rx="4.5" fill="#0b1d26" />
          <path d="M6.5 8.5c1.6-2 4.3-2.6 6.8-1.6l3.2 1.3H6.5V8.5z" fill="#fec514" />
          <rect x="6" y="10.2" width="12" height="3.6" rx="1.8" fill="#00bfb3" />
          <path d="M6.5 15.5h10l-3.2 1.3c-2.5 1-5.2.4-6.8-1.3z" fill="#0077cc" />
        </>
      )}
    </svg>
  );
};
