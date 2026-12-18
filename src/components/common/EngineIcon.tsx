import React, { useId } from 'react';
import { CONNECTION_COLOR_HEX } from '../../../shared/connectionColors';
import type { DatabaseEngine } from '../../../shared/types';

export { CONNECTION_COLOR_HEX };

export const ENGINE_META: Record<
  DatabaseEngine,
  { label: string; short: string; defaultPort?: number; color: string }
> = {
  mysql: { label: 'MySQL', short: 'My', defaultPort: 3306, color: '#057693' },
  mariadb: { label: 'MariaDB', short: 'Ma', defaultPort: 3306, color: '#1a476c' },
  postgres: { label: 'PostgreSQL', short: 'PG', defaultPort: 5432, color: '#366894' },
  sqlite: { label: 'SQLite', short: 'SL', color: '#118668' },
  mssql: { label: 'SQL Server', short: 'MS', defaultPort: 1433, color: '#c4332c' },
  oracle: { label: 'Oracle', short: 'Or', defaultPort: 1521, color: '#d43025' },
  mongodb: { label: 'MongoDB', short: 'Mg', defaultPort: 27017, color: '#096946' },
  redis: { label: 'Redis', short: 'Rd', defaultPort: 6379, color: '#cb3538' },
  elasticsearch: { label: 'Elasticsearch', short: 'ES', defaultPort: 9200, color: '#1b2631' },
  dm: { label: '达梦 (DM8)', short: 'DM', defaultPort: 5236, color: '#b92a2d' },
  kingbase: { label: '人大金仓', short: 'KB', defaultPort: 54321, color: '#a82228' },
  opengauss: { label: 'openGauss', short: 'OG', defaultPort: 5432, color: '#534fe0' },
  gaussdb: { label: 'GaussDB', short: 'GD', defaultPort: 8000, color: '#7647df' },
  oceanbase: { label: 'OceanBase', short: 'OB', defaultPort: 2881, color: '#156bea' },
  oceanbase_oracle: { label: 'OceanBase (Oracle)', short: 'OO', defaultPort: 2881, color: '#1752c5' },
  tidb: { label: 'TiDB', short: 'Ti', defaultPort: 4000, color: '#d3234a' },
  polardb: { label: 'PolarDB', short: 'PB', defaultPort: 3306, color: '#0887c5' },
  doris: { label: 'Apache Doris', short: 'Do', defaultPort: 9030, color: '#11978a' },
};

const ENGINE_GRADIENTS: Record<DatabaseEngine, [string, string]> = {
  mysql: ['#0a8fad', '#005d78'],
  mariadb: ['#235b8a', '#10324d'],
  postgres: ['#4682b4', '#264e73'],
  sqlite: ['#16a07d', '#0b6b53'],
  mssql: ['#e0483e', '#a81e1a'],
  oracle: ['#f04438', '#b81d13'],
  mongodb: ['#0c8559', '#054c33'],
  redis: ['#e5484d', '#b22222'],
  elasticsearch: ['#253442', '#101820'],
  dm: ['#d9383a', '#991b1f'],
  kingbase: ['#c82d32', '#87181d'],
  opengauss: ['#6366f1', '#4338ca'],
  gaussdb: ['#8b5cf6', '#6133c9'],
  oceanbase: ['#2b82ff', '#0055d4'],
  oceanbase_oracle: ['#1e64e8', '#103fa3'],
  tidb: ['#ef335a', '#b8143a'],
  polardb: ['#0ea5e9', '#0369a1'],
  doris: ['#14b8a6', '#0f766e'],
};

// Continuous-corner Apple macOS squircle tile inside 24x24 viewBox
const SQUIRCLE_PATH =
  'M12 1.5C17.5 1.5 19.6 1.6 21 3C22.4 4.4 22.5 6.5 22.5 12C22.5 17.5 22.4 19.6 21 21C19.6 22.4 17.5 22.5 12 22.5C6.5 22.5 4.4 22.4 3 21C1.6 19.6 1.5 17.5 1.5 12C1.5 6.5 1.6 4.4 3 3C4.4 1.6 6.5 1.5 12 1.5Z';

const SQUIRCLE_RIM_PATH =
  'M12 1.9C17.3 1.9 19.3 2 20.65 3.35C22 4.7 22.1 6.7 22.1 12C22.1 17.3 22 19.3 20.65 20.65C19.3 22 17.3 22.1 12 22.1C6.7 22.1 4.7 22 3.35 20.65C2 19.3 1.9 17.3 1.9 12C1.9 6.7 2 4.7 3.35 3.35C4.7 2 6.7 1.9 12 1.9Z';

export const EngineIcon: React.FC<{
  engine: DatabaseEngine;
  size?: number;
  className?: string;
}> = ({ engine, size = 16, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const meta = ENGINE_META[engine] || ENGINE_META.sqlite;
  const [gradTop, gradBottom] = ENGINE_GRADIENTS[engine] || ENGINE_GRADIENTS.sqlite;
  const bgId = `sq-bg-${uid}`;
  const rimId = `sq-rim-${uid}`;
  const isDarkTile = engine === 'elasticsearch';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 block ${className}`.trim()}
      aria-label={meta.label}
    >
      <defs>
        <linearGradient id={bgId} x1="12" y1="1.5" x2="12" y2="22.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={gradTop} />
          <stop offset="100%" stopColor={gradBottom} />
        </linearGradient>
        <linearGradient id={rimId} x1="12" y1="1.9" x2="12" y2="22.1" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={isDarkTile ? 0.26 : 0.3} />
          <stop offset="50%" stopColor="#ffffff" stopOpacity={isDarkTile ? 0.1 : 0.06} />
          <stop offset="100%" stopColor="#ffffff" stopOpacity={isDarkTile ? 0.06 : 0.02} />
        </linearGradient>
      </defs>

      <path d={SQUIRCLE_PATH} fill={`url(#${bgId})`} />
      <path d={SQUIRCLE_RIM_PATH} stroke={`url(#${rimId})`} strokeWidth="0.7" />

      {engine === 'mysql' && (
        <>
          <ellipse cx="12" cy="8.1" rx="5.1" ry="1.95" fill="#ffffff" />
          <path
            d="M6.9 8.7V11.8C6.9 12.88 9.18 13.75 12 13.75C14.82 13.75 17.1 12.88 17.1 11.8V8.7C15.95 9.52 14.08 10 12 10C9.92 10 8.05 9.52 6.9 8.7Z"
            fill="#ffffff"
            fillOpacity="0.82"
          />
          <path
            d="M6.9 12.45V15.55C6.9 16.63 9.18 17.5 12 17.5C14.82 17.5 17.1 16.63 17.1 15.55V12.45C15.95 13.27 14.08 13.75 12 13.75C9.92 13.75 8.05 13.27 6.9 12.45Z"
            fill="#ffbe4f"
          />
        </>
      )}

      {engine === 'mariadb' && (
        <>
          <path
            d="M6.4 16.2C7.8 13.2 9.9 9.5 12.9 8.7C14.9 8.2 16.5 9.1 17.6 10.5C16.6 10.8 15.7 11.2 15.1 11.9C15.9 12.3 16.4 13.1 16.3 14.1C14.6 15.6 11.6 16.5 6.4 16.2Z"
            fill="#f2c68d"
          />
          <circle cx="14.2" cy="10.4" r="0.85" fill="#10324d" />
        </>
      )}

      {engine === 'postgres' && (
        <>
          <path
            d="M9.2 15.4C7.9 14.8 7.2 13.4 7.2 11.6C7.2 8.9 9.3 7.2 12 7.2C14.7 7.2 16.8 8.9 16.8 11.6C16.8 13.3 16.1 14.7 14.9 15.3"
            stroke="#ffffff"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            d="M12 12.6V16.6C12 17.5 12.8 18 13.6 17.7"
            stroke="#ffffff"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle cx="10.1" cy="10.6" r="0.95" fill="#ffffff" />
          <circle cx="13.9" cy="10.6" r="0.95" fill="#ffffff" />
        </>
      )}

      {engine === 'sqlite' && (
        <>
          <path
            d="M7.5 17C8.6 11.9 12.1 8.1 17 6.8C16.1 10.4 13.7 14.1 10.1 16.1L7.5 17Z"
            fill="#ffffff"
            fillOpacity="0.96"
          />
          <path
            d="M7.8 16.7C10.1 13.8 12.9 11 15.6 8.5"
            stroke="#0b6b53"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </>
      )}

      {engine === 'mssql' && (
        <>
          <ellipse
            cx="12"
            cy="8.2"
            rx="5"
            ry="1.9"
            fill="#ffffff"
            fillOpacity="0.22"
            stroke="#ffffff"
            strokeWidth="1.6"
          />
          <path
            d="M7 8.2V15.8C7 16.85 9.24 17.7 12 17.7C14.76 17.7 17 16.85 17 15.8V8.2"
            stroke="#ffffff"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M7 12C7 13.05 9.24 13.9 12 13.9C14.76 13.9 17 13.05 17 12"
            stroke="#ffffff"
            strokeWidth="1.45"
            strokeOpacity="0.88"
          />
        </>
      )}

      {engine === 'oracle' && (
        <rect
          x="6"
          y="8.7"
          width="12"
          height="6.6"
          rx="3.3"
          stroke="#ffffff"
          strokeWidth="2.1"
        />
      )}

      {engine === 'mongodb' && (
        <>
          <path
            d="M12 6.2C14.4 8.7 15.4 11.3 15.4 13.5C15.4 15.8 13.9 17.4 12 18C10.1 17.4 8.6 15.8 8.6 13.5C8.6 11.3 9.6 8.7 12 6.2Z"
            fill="#3ee07a"
          />
          <path
            d="M12 8.4V18.8"
            stroke="#065237"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </>
      )}

      {engine === 'redis' && (
        <>
          <path d="M12 6.5L17.4 9.1L12 11.7L6.6 9.1L12 6.5Z" fill="#ffffff" />
          <path
            d="M6.6 12.1L12 14.7L17.4 12.1"
            stroke="#ffffff"
            strokeOpacity="0.86"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M6.6 15L12 17.6L17.4 15"
            stroke="#ffffff"
            strokeOpacity="0.62"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}

      {engine === 'elasticsearch' && (
        <>
          <path
            d="M7.4 9.4C8.4 7.7 10.1 6.7 12.1 6.7C13.9 6.7 15.5 7.5 16.4 8.9C16.6 9.2 16.4 9.6 16 9.6H7.7C7.4 9.6 7.2 9.5 7.4 9.4Z"
            fill="#ffd13b"
          />
          <rect x="6.4" y="10.6" width="11.2" height="2.8" rx="1.4" fill="#00c7b7" />
          <path
            d="M7.4 14.6C8.4 16.3 10.1 17.3 12.1 17.3C13.9 17.3 15.5 16.5 16.4 15.1C16.6 14.8 16.4 14.4 16 14.4H7.7C7.4 14.4 7.2 14.5 7.4 14.6Z"
            fill="#2aa3ff"
          />
        </>
      )}

      {engine === 'dm' && (
        <>
          <path
            d="M8 16.2V7.8H11.1C13.6 7.8 15.2 9.5 15.2 12C15.2 14.5 13.6 16.2 11.1 16.2H8Z"
            stroke="#ffffff"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="16.9" cy="8.1" r="1.4" fill="#ffd60a" />
        </>
      )}

      {engine === 'kingbase' && (
        <>
          <path
            d="M8.8 16.7V9.3M15.1 9.5L10.3 13L15.1 16.5"
            stroke="#ffffff"
            strokeWidth="1.95"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9.4 7.2L10.9 5.9L12 7L13.1 5.9L14.6 7.2"
            stroke="#ffd60a"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}

      {engine === 'opengauss' && (
        <>
          <path
            d="M15.9 9.5C15 7.9 13.4 7 11.6 7C8.9 7 7 9.1 7 12C7 14.9 8.9 17 11.6 17C14 17 15.9 15.3 16.2 12.8"
            stroke="#ffffff"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M12.1 12.4H16.5V16"
            stroke="#64d2ff"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}

      {engine === 'gaussdb' && (
        <>
          <ellipse cx="12" cy="8.4" rx="4.8" ry="1.8" stroke="#ffffff" strokeWidth="1.55" />
          <path
            d="M7.2 8.4V15.5C7.2 16.55 9.35 17.4 12 17.4C14.65 17.4 16.8 16.55 16.8 15.5V8.4"
            stroke="#ffffff"
            strokeWidth="1.55"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="13.2" r="1.45" fill="#e9d5ff" />
        </>
      )}

      {engine === 'oceanbase' && (
        <>
          <path
            d="M6.8 10C8 8.7 9.3 8.7 10.5 10C11.7 11.3 12.8 11.3 14 10C15.1 8.8 16.1 8.8 17.2 10"
            stroke="#ffffff"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
          <path
            d="M6.8 14.2C8 12.9 9.3 12.9 10.5 14.2C11.7 15.5 12.8 15.5 14 14.2C15.1 13 16.1 13 17.2 14.2"
            stroke="#7dd3fc"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
        </>
      )}

      {engine === 'oceanbase_oracle' && (
        <>
          <circle cx="12" cy="12" r="4.5" stroke="#ffffff" strokeWidth="1.85" />
          <path
            d="M9.1 12.2C9.9 11.4 10.8 11.4 11.6 12.2C12.4 13 13.3 13 14.1 12.2C14.5 11.8 14.8 11.7 15.1 11.8"
            stroke="#7dd3fc"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <circle cx="16.4" cy="7.6" r="2.1" fill="#ff9500" stroke="#164ec2" strokeWidth="0.9" />
        </>
      )}

      {engine === 'tidb' && (
        <>
          <path
            d="M12 6L17.2 9V15L12 18L6.8 15V9L12 6Z"
            stroke="#ffffff"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          <path
            d="M9.5 10.2H14.5M12 10.2V14.7"
            stroke="#ffffff"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </>
      )}

      {engine === 'polardb' && (
        <>
          <path
            d="M12 6.8V17.2M7.5 9.4L16.5 14.6M16.5 9.4L7.5 14.6"
            stroke="#ffffff"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <circle cx="12" cy="12" r="1.7" fill="#bae6fd" />
        </>
      )}

      {engine === 'doris' && (
        <>
          <path
            d="M12 6.2L17.4 12L12 17.8L6.6 12Z"
            fill="#ffffff"
            fillOpacity="0.16"
            stroke="#ffffff"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="1.75" fill="#99f6e4" />
        </>
      )}
    </svg>
  );
};
