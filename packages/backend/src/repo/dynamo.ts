import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
  type QueryCommandInput,
} from '@aws-sdk/lib-dynamodb';
import type { Activity, AppNotification, Commitment, Conversation, Project, UserProfile } from '@promisegraph/shared';
import type { Repository } from './types';

/**
 * Single-table DynamoDB design (see docs/DATA_MODEL.md).
 *
 *  PK              SK                         Entity
 *  USER#<uid>      PROFILE                    UserProfile
 *  USER#<uid>      CONV#<conversationId>      Conversation
 *  USER#<uid>      COMMIT#<commitmentId>      Commitment
 *  USER#<uid>      PROJECT#<projectId>        Project
 *  USER#<uid>      ACT#<timestamp>#<id>       Activity
 *  USER#<uid>      NOTIF#<timestamp>#<id>     Notification
 *
 *  GSI1 (status/deadline):   GSI1PK = USER#<uid>#STATUS#<status>   GSI1SK = <deadline|9999-12-31>#<commitmentId>
 *  GSI2 (by conversation):   GSI2PK = USER#<uid>#CONV#<convId>     GSI2SK = COMMIT#<commitmentId>
 *  GSI3 (open deadlines, sparse; monitor only): GSI3PK = OPEN#<yyyy-mm>  GSI3SK = <deadline>#<uid>#<commitmentId>
 *
 * GSI3 is sharded by deadline month so the monitor's cross-user scan does not create a single hot partition.
 */
const userPk = (uid: string) => `USER#${uid}`;
const NO_DEADLINE = '9999-12-31';

type Item = Record<string, unknown>;

function strip<T>(item: Item | undefined): T | null {
  if (!item) return null;
  const { PK, SK, GSI1PK, GSI1SK, GSI2PK, GSI2SK, GSI3PK, GSI3SK, entity, ...rest } = item;
  void PK; void SK; void GSI1PK; void GSI1SK; void GSI2PK; void GSI2SK; void GSI3PK; void GSI3SK; void entity;
  return rest as T;
}

function monthsBetween(from: string, to: string): string[] {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  const out: string[] = [];
  let y = fy;
  let m = fm;
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}

export class DynamoRepository implements Repository {
  readonly kind = 'dynamodb' as const;
  private readonly doc: DynamoDBDocumentClient;

  constructor(private readonly table: string, region: string) {
    this.doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
      marshallOptions: { removeUndefinedValues: true, convertClassInstanceToMap: false },
    });
  }

  private async put(item: Item) {
    await this.doc.send(new PutCommand({ TableName: this.table, Item: item }));
  }

  private async get(pk: string, sk: string) {
    const r = await this.doc.send(new GetCommand({ TableName: this.table, Key: { PK: pk, SK: sk } }));
    return r.Item;
  }

  private async queryAll(input: Omit<QueryCommandInput, 'TableName'>, max = Infinity): Promise<Item[]> {
    const items: Item[] = [];
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(new QueryCommand({ TableName: this.table, ...input, ExclusiveStartKey }));
      items.push(...((r.Items as Item[]) ?? []));
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey && items.length < max);
    return items.slice(0, max);
  }

  private async queryPrefix(uid: string, prefix: string, opts: { limit?: number; newestFirst?: boolean } = {}) {
    return this.queryAll(
      {
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :sk)',
        ExpressionAttributeValues: { ':pk': userPk(uid), ':sk': prefix },
        ScanIndexForward: !opts.newestFirst,
        Limit: opts.limit,
      },
      opts.limit ?? Infinity,
    );
  }

  private async batchDelete(keys: { PK: string; SK: string }[]) {
    for (let i = 0; i < keys.length; i += 25) {
      let requests = keys.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } }));
      for (let attempt = 0; requests.length && attempt < 5; attempt++) {
        const r = await this.doc.send(new BatchWriteCommand({ RequestItems: { [this.table]: requests } }));
        requests = (r.UnprocessedItems?.[this.table] as typeof requests) ?? [];
        if (requests.length) await new Promise((res) => setTimeout(res, 100 * 2 ** attempt));
      }
    }
  }

  private async batchPut(items: Item[]) {
    for (let i = 0; i < items.length; i += 25) {
      let requests = items.slice(i, i + 25).map((Item) => ({ PutRequest: { Item } }));
      for (let attempt = 0; requests.length && attempt < 5; attempt++) {
        const r = await this.doc.send(new BatchWriteCommand({ RequestItems: { [this.table]: requests } }));
        requests = (r.UnprocessedItems?.[this.table] as typeof requests) ?? [];
        if (requests.length) await new Promise((res) => setTimeout(res, 100 * 2 ** attempt));
      }
      if (requests.length) throw new Error('DynamoDB batch write left unprocessed items');
    }
  }

  // ---- profile
  async getProfile(uid: string) {
    return strip<UserProfile>(await this.get(userPk(uid), 'PROFILE'));
  }
  async putProfile(p: UserProfile) {
    await this.put({ PK: userPk(p.userId), SK: 'PROFILE', entity: 'User', ...p });
  }

  // ---- conversations
  async putConversation(c: Conversation) {
    await this.put({ PK: userPk(c.userId), SK: `CONV#${c.conversationId}`, entity: 'Conversation', ...c });
  }
  async getConversation(uid: string, id: string) {
    return strip<Conversation>(await this.get(userPk(uid), `CONV#${id}`));
  }
  async listConversations(uid: string) {
    return (await this.queryPrefix(uid, 'CONV#')).map((i) => strip<Conversation>(i)!);
  }
  async deleteConversation(uid: string, id: string) {
    await this.doc.send(new DeleteCommand({ TableName: this.table, Key: { PK: userPk(uid), SK: `CONV#${id}` } }));
  }

  // ---- commitments
  private commitmentItem(c: Commitment): Item {
    const item: Item = {
      PK: userPk(c.userId),
      SK: `COMMIT#${c.commitmentId}`,
      entity: 'Commitment',
      GSI1PK: `${userPk(c.userId)}#STATUS#${c.status}`,
      GSI1SK: `${c.deadline ?? NO_DEADLINE}#${c.commitmentId}`,
      ...c,
    };
    if (c.conversationId) {
      item.GSI2PK = `${userPk(c.userId)}#CONV#${c.conversationId}`;
      item.GSI2SK = `COMMIT#${c.commitmentId}`;
    }
    if (c.status === 'pending' && c.deadline) {
      item.GSI3PK = `OPEN#${c.deadline.slice(0, 7)}`;
      item.GSI3SK = `${c.deadline}#${c.userId}#${c.commitmentId}`;
    }
    return item;
  }
  async putCommitment(c: Commitment) {
    await this.put(this.commitmentItem(c));
  }
  async putCommitments(cs: Commitment[]) {
    await this.batchPut(cs.map((c) => this.commitmentItem(c)));
  }
  async getCommitment(uid: string, id: string) {
    return strip<Commitment>(await this.get(userPk(uid), `COMMIT#${id}`));
  }
  async listCommitments(uid: string) {
    return (await this.queryPrefix(uid, 'COMMIT#')).map((i) => strip<Commitment>(i)!);
  }
  async listCommitmentsByConversation(uid: string, conversationId: string) {
    const items = await this.queryAll({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': `${userPk(uid)}#CONV#${conversationId}` },
    });
    return items.map((i) => strip<Commitment>(i)!);
  }
  async listCommitmentsByStatus(uid: string, status: Commitment['status']) {
    const items = await this.queryAll({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': `${userPk(uid)}#STATUS#${status}` },
    });
    return items.map((i) => strip<Commitment>(i)!);
  }
  async deleteCommitment(uid: string, id: string) {
    await this.doc.send(new DeleteCommand({ TableName: this.table, Key: { PK: userPk(uid), SK: `COMMIT#${id}` } }));
  }
  async listOpenCommitmentsDueBy(date: string) {
    // Overdue items older than 12 months are not re-scanned; they were notified long ago.
    const from = `${Number(date.slice(0, 4)) - 1}${date.slice(4, 7)}`;
    const out: Commitment[] = [];
    for (const month of monthsBetween(from, date.slice(0, 7))) {
      const items = await this.queryAll({
        IndexName: 'GSI3',
        KeyConditionExpression: 'GSI3PK = :pk AND GSI3SK <= :max',
        ExpressionAttributeValues: { ':pk': `OPEN#${month}`, ':max': `${date}#\uFFFF` },
      });
      out.push(...items.map((i) => strip<Commitment>(i)!));
    }
    return out;
  }

  // ---- projects
  async putProject(p: Project) {
    await this.put({ PK: userPk(p.userId), SK: `PROJECT#${p.projectId}`, entity: 'Project', ...p });
  }
  async getProject(uid: string, id: string) {
    return strip<Project>(await this.get(userPk(uid), `PROJECT#${id}`));
  }
  async listProjects(uid: string) {
    return (await this.queryPrefix(uid, 'PROJECT#')).map((i) => strip<Project>(i)!);
  }
  async deleteProject(uid: string, id: string) {
    await this.doc.send(new DeleteCommand({ TableName: this.table, Key: { PK: userPk(uid), SK: `PROJECT#${id}` } }));
  }

  // ---- activity
  private activityItem(a: Activity): Item {
    return { PK: userPk(a.userId), SK: `ACT#${a.timestamp}#${a.activityId}`, entity: 'Activity', ...a };
  }
  async putActivity(a: Activity) {
    await this.put(this.activityItem(a));
  }
  async putActivities(items: Activity[]) {
    await this.batchPut(items.map((a) => this.activityItem(a)));
  }
  async listActivity(uid: string, limit: number) {
    return (await this.queryPrefix(uid, 'ACT#', { limit, newestFirst: true })).map((i) => strip<Activity>(i)!);
  }

  // ---- notifications
  async putNotification(n: AppNotification) {
    await this.put({ PK: userPk(n.userId), SK: `NOTIF#${n.createdAt}#${n.notificationId}`, entity: 'Notification', ...n });
  }
  async listNotifications(uid: string, limit: number) {
    return (await this.queryPrefix(uid, 'NOTIF#', { limit, newestFirst: true })).map((i) => strip<AppNotification>(i)!);
  }
  async markNotificationsRead(uid: string, ids: string[] | 'all') {
    const items = await this.queryPrefix(uid, 'NOTIF#', { newestFirst: true, limit: 200 });
    const pending = items.filter((item) => {
      const n = strip<AppNotification>(item)!;
      return !n.read && (ids === 'all' || ids.includes(n.notificationId));
    });
    for (let i = 0; i < pending.length; i += 10) {
      await Promise.all(
        pending.slice(i, i + 10).map((item) =>
          this.doc.send(
            new UpdateCommand({
              TableName: this.table,
              Key: { PK: item.PK, SK: item.SK },
              UpdateExpression: 'SET #r = :t',
              ExpressionAttributeNames: { '#r': 'read' },
              ExpressionAttributeValues: { ':t': true },
            }),
          ),
        ),
      );
    }
  }

  async deleteAllUserData(uid: string) {
    const items = await this.queryAll({
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': userPk(uid) },
      ProjectionExpression: 'PK, SK',
    });
    const keys = items.filter((i) => i.SK !== 'PROFILE').map((i) => ({ PK: i.PK as string, SK: i.SK as string }));
    await this.batchDelete(keys);
    return keys.length;
  }
}
