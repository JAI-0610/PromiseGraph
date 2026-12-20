import { config } from '../config';
import { DynamoRepository } from './dynamo';
import { LocalFileRepository } from './local';
import type { Repository } from './types';

let instance: Repository | null = null;

export function getRepository(): Repository {
  if (!instance) {
    instance =
      config.storage === 'dynamodb'
        ? new DynamoRepository(config.tableName, config.region)
        : new LocalFileRepository(config.localDataDir);
  }
  return instance;
}

export type { Repository };
