import fs from 'fs';
import net from 'net';
import { Client } from 'ssh2';
import type { SshConfig } from '../../shared/types';

export interface SshTunnelHandle {
  localHost: string;
  localPort: number;
  close: () => Promise<void>;
}

export async function createSshTunnel(
  ssh: SshConfig,
  targetHost: string,
  targetPort: number
): Promise<SshTunnelHandle> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    const sockets = new Set<net.Socket>();
    let server: net.Server | null = null;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      try {
        server?.close();
      } catch {
        // ignore
      }
      try {
        conn.end();
      } catch {
        // ignore
      }
      reject(err);
    };

    conn.on('error', (err) => fail(err));

    conn.on('ready', () => {
      server = net.createServer((sock) => {
        sockets.add(sock);
        sock.on('close', () => sockets.delete(sock));

        conn.forwardOut(
          sock.remoteAddress || '127.0.0.1',
          sock.remotePort || 0,
          targetHost,
          targetPort,
          (err, stream) => {
            if (err) {
              sock.destroy(err);
              return;
            }
            sock.pipe(stream).pipe(sock);
            stream.on('error', () => sock.destroy());
            sock.on('error', () => stream.destroy());
          }
        );
      });

      server.on('error', (err) => fail(err));
      server.listen(0, '127.0.0.1', () => {
        const addr = server!.address();
        if (!addr || typeof addr === 'string') {
          fail(new Error('Failed to bind local SSH tunnel port'));
          return;
        }
        settled = true;
        resolve({
          localHost: '127.0.0.1',
          localPort: addr.port,
          close: async () => {
            for (const s of sockets) {
              try {
                s.destroy();
              } catch {
                // ignore
              }
            }
            await new Promise<void>((res) => {
              if (!server) return res();
              server.close(() => res());
            });
            conn.end();
          },
        });
      });
    });

    const connectConfig: Record<string, unknown> = {
      host: ssh.host,
      port: ssh.port || 22,
      username: ssh.username,
      readyTimeout: 15000,
    };

    if (ssh.authMethod === 'key') {
      if (!ssh.privateKeyPath || !fs.existsSync(ssh.privateKeyPath)) {
        fail(new Error(`SSH private key file not found: ${ssh.privateKeyPath || '(empty)'}`));
        return;
      }
      connectConfig.privateKey = fs.readFileSync(ssh.privateKeyPath);
      if (ssh.passphrase) connectConfig.passphrase = ssh.passphrase;
    } else {
      connectConfig.password = ssh.password || '';
    }

    conn.connect(connectConfig as Parameters<Client['connect']>[0]);
  });
}
