import { overrideEmbeddingModels, overrideModels } from '@nestjs/ai/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import { Test } from '@nestjs/testing';
import type { EmbeddingModel, LanguageModel } from 'ai';
import request from 'supertest';
import { AiSettings } from '../../src/ai/ai-settings.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { TriageQueue } from '../../src/triage/triage-queue.js';
import { hashingEmbedder, unexpectedChat } from './fake-ai.js';

export type RoleName = 'ADMIN' | 'MANAGER' | 'AGENT' | 'CUSTOMER';

export interface Session {
  id: string;
  email: string;
  token: string;
}

export const PASSWORD = 'correct horse battery';
export const UNKNOWN_ID = '0198a000-0000-7000-8000-000000000000';

export interface AppOptions {
  /** Default: fails any call. Tests of AI features pass a FakeModel. */
  chat?: LanguageModel;
  /** Default: hashingEmbedder(). */
  embeddings?: EmbeddingModel;
  /** false: run as a server without OPENAI_API_KEY. Default true. */
  aiEnabled?: boolean;
  /**
   * true: new tickets are triaged by the chat model, as in production.
   * Default false, so tests of other features never call the model.
   */
  triage?: boolean;
  /**
   * true: listen on a random port, for WebSocket clients (see baseUrl()).
   * Default false: supertest drives the server without a port.
   */
  listen?: boolean;
}

/**
 * Boots the real app once per describe block and returns request helpers.
 * Must be called inside a `describe`. AI models are always fakes: tests never
 * reach OpenAI.
 */
export function useApp(options: AppOptions = {}) {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  // Each user creation and sign-in hashes with argon2: setup can be slow.
  vi.setConfig({ testTimeout: 60_000 });

  beforeAll(async () => {
    let builder = Test.createTestingModule({ imports: [AppModule] });
    builder = overrideModels(builder, {
      default: options.chat ?? unexpectedChat(),
    });
    builder = overrideEmbeddingModels(builder, {
      default: options.embeddings ?? hashingEmbedder(),
    });
    if (!options.triage) {
      builder = builder.overrideProvider(TriageQueue).useValue({
        triage: async () => {},
        scheduleSweep: async () => {},
      } satisfies Pick<TriageQueue, 'triage' | 'scheduleSweep'>);
    }
    if (options.aiEnabled === false) {
      builder = builder.overrideProvider(AiSettings).useValue(
        Object.assign(Object.create(AiSettings.prototype) as AiSettings, {
          enabled: false,
          chatModel: 'none',
          embeddingModel: 'none',
        }),
      );
    }
    const moduleRef = await builder.compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    if (options.listen) await app.listen(0, '127.0.0.1');
    else await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(() => app.close());

  const toSession = (res: request.Response): Session => ({
    id: res.body.user.id,
    email: res.body.user.email,
    token: res.body.accessToken,
  });

  /** Registers a new organization and returns its admin. */
  const registerOrg = async (name: string): Promise<Session> =>
    toSession(
      await http()
        .post('/api/auth/register')
        .send({
          organizationName: name,
          firstName: 'Admin',
          lastName: name,
          email: `admin@${name.toLowerCase()}.example`,
          password: PASSWORD,
        })
        .expect(201),
    );

  let counter = 0;
  /** Creates a user through the API as `by`, then signs them in. */
  const makeUser = async (by: Session, role: RoleName): Promise<Session> => {
    counter += 1;
    const email = `${role.toLowerCase()}${counter}@x.example`;
    await http()
      .post('/api/users')
      .set('Authorization', `Bearer ${by.token}`)
      .send({
        email,
        firstName: role.charAt(0) + role.slice(1).toLowerCase(),
        lastName: `N${counter}`,
        role,
        password: PASSWORD,
      })
      .expect(201);
    return toSession(
      await http()
        .post('/api/auth/login')
        .send({ email, password: PASSWORD })
        .expect(200),
    );
  };

  const send =
    (method: 'get' | 'post' | 'patch' | 'put' | 'delete') =>
    (s: Session, url: string, body?: object) => {
      const req = http()[method](url).set('Authorization', `Bearer ${s.token}`);
      return body === undefined ? req : req.send(body);
    };

  /** http://127.0.0.1:<port>, when started with `listen: true`. */
  const baseUrl = (): string => {
    const address = (app.getHttpServer() as Server).address();
    if (!address || typeof address === 'string') {
      throw new Error('Start the app with useApp({ listen: true })');
    }
    return `http://127.0.0.1:${address.port}`;
  };

  return {
    http,
    baseUrl,
    prisma: () => prisma,
    registerOrg,
    makeUser,
    get: send('get'),
    post: send('post'),
    patch: send('patch'),
    put: send('put'),
    del: send('delete'),
  };
}
