/**
 * Nhà cung cấp OAuth giả chạy cục bộ trong test: trang đồng ý tự động,
 * token endpoint, userinfo/email endpoint. Không gọi Google/GitHub thật.
 *
 * Mỗi fake provider (google/github) là một app Express riêng, listen trên
 * cổng ngẫu nhiên. Test điều khiển hành vi qua `FakeOAuthServer`:
 * email trả về, email_verified, subject/id.
 */

import { randomBytes } from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';

export interface FakeProfile {
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

interface IssuedCode {
  readonly profileKey: string;
}

/** Fake provider: google (OIDC userinfo) hoặc github (user + emails). */
export class FakeOAuthServer {
  readonly kind: 'google' | 'github';
  readonly app: Express;
  private server: import('node:http').Server | undefined;
  private readonly codes = new Map<string, IssuedCode>();
  private readonly profiles = new Map<string, FakeProfile>();

  constructor(kind: 'google' | 'github') {
    this.kind = kind;
    this.app = express();
    this.app.use(express.urlencoded({ extended: false }));
    this.app.use(express.json());

    this.app.get('/authorize', (req: Request, res: Response) => {
      const redirect = String(req.query.redirect_uri ?? '');
      const state = String(req.query.state ?? '');
      const key = randomBytes(8).toString('hex');
      const profile = this.profiles.get('default') ?? {
        subject: `sub-${key}`,
        email: 'nguoi@example.test',
        emailVerified: true,
        name: 'Nguoi Test',
      };
      this.profiles.set(key, profile);
      this.codes.set(key, { profileKey: key });
      const url = new URL(redirect);
      url.searchParams.set('code', key);
      url.searchParams.set('state', state);
      res.redirect(302, url.toString());
    });

    this.app.post('/token', (req: Request, res: Response) => {
      const code = String(req.body.code ?? '');
      if (!this.codes.has(code)) {
        res.status(400).json({ error: 'invalid_grant' });
        return;
      }
      res.json({ access_token: `tok-${code}`, token_type: 'Bearer', expires_in: 3600 });
    });

    if (kind === 'google') {
      this.app.get('/userinfo', (req: Request, res: Response) => {
        const profile = this.profileOf(req);
        if (profile === undefined) {
          res.status(401).json({ error: 'invalid_token' });
          return;
        }
        res.json({
          sub: profile.subject,
          email: profile.email,
          email_verified: profile.emailVerified,
          name: profile.name,
        });
      });
    } else {
      this.app.get('/user', (req: Request, res: Response) => {
        const profile = this.profileOf(req);
        if (profile === undefined) {
          res.status(401).json({ message: 'Bad credentials' });
          return;
        }
        res.json({ id: profile.subject, login: 'giathiet', name: profile.name });
      });
      this.app.get('/user/emails', (req: Request, res: Response) => {
        const profile = this.profileOf(req);
        if (profile === undefined) {
          res.status(401).json({ message: 'Bad credentials' });
          return;
        }
        res.json([{ email: profile.email, primary: true, verified: profile.emailVerified, visibility: 'public' }]);
      });
    }
  }

  private profileOf(req: Request): FakeProfile | undefined {
    const authorization = req.header('authorization') ?? '';
    const match = /^Bearer (.+)$/.exec(authorization);
    if (match === null) return undefined;
    const token = match[1] ?? '';
    if (!token.startsWith('tok-')) return undefined;
    const code = token.slice('tok-'.length);
    const issued = this.codes.get(code);
    if (issued === undefined) return undefined;
    return this.profiles.get(issued.profileKey);
  }

  /** Đặt hồ sơ cho lần authorize tiếp theo. */
  setNextProfile(profile: FakeProfile): void {
    this.profiles.set('default', profile);
  }

  /** Chạy trên cổng ngẫu nhiên, trả về base URL. */
  async start(): Promise<string> {
    await new Promise<void>((resolve) => {
      this.server = this.app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = this.server?.address();
    if (typeof address === 'object' && address !== null) {
      return `http://127.0.0.1:${(address as { port: number }).port}`;
    }
    throw new Error('khong mo duoc fake oauth');
  }

  async stop(): Promise<void> {
    const server = this.server;
    if (server === undefined) return;
    await new Promise<void>((resolve, reject) => {
      server.close((error?: Error) => {
        if (error !== undefined) reject(error);
        else resolve();
      });
    });
  }
}
