/**
 * Runtime configuration, read once from environment variables.
 * See packages/backend/.env.example for local values and infra/template.yaml for AWS values.
 */
export type AiProviderSetting = 'bedrock' | 'local-rules';

function env(name: string, fallback?: string): string | undefined {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

const isLambda = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);

export const config = {
  isLambda,
  version: '0.1.0',
  region: env('AWS_REGION', env('AWS_DEFAULT_REGION', 'us-east-1'))!,
  aiProvider: (env('AI_PROVIDER', isLambda ? 'bedrock' : 'local-rules') as AiProviderSetting),
  /** When true, a failed Bedrock call falls back to the local extractor and the result is labelled as such. */
  aiFallbackToLocal: env('AI_FALLBACK_TO_LOCAL', 'false') === 'true',
  bedrockModelId: env('BEDROCK_MODEL_ID', 'us.anthropic.claude-opus-5-5')!,
  bedrockAssistantModelId: env('BEDROCK_ASSISTANT_MODEL_ID', env('BEDROCK_MODEL_ID', 'us.anthropic.claude-opus-5-5'))!,
  bedrockMaxTokens: Number(env('BEDROCK_MAX_TOKENS', '16000')),
  storage: (env('STORAGE', isLambda ? 'dynamodb' : 'local') as 'dynamodb' | 'local'),
  tableName: env('TABLE_NAME', 'PromiseGraph')!,
  fileStorage: (env('FILE_STORAGE', isLambda ? 's3' : 'local') as 's3' | 'local'),
  uploadBucket: env('UPLOAD_BUCKET'),
  authMode: (env('AUTH_MODE', isLambda ? 'cognito' : 'local') as 'cognito' | 'local'),
  localUserId: env('LOCAL_USER_ID', 'local-dev-user')!,
  extractFunctionName: env('EXTRACT_FUNCTION_NAME'),
  sesFromEmail: env('SES_FROM_EMAIL'),
  corsOrigin: env('CORS_ORIGIN', '*')!,
  port: Number(env('PORT', '4000')),
  publicBaseUrl: env('PUBLIC_BASE_URL', `http://localhost:${env('PORT', '4000')}`)!,
  localDataDir: env('LOCAL_DATA_DIR', '.data')!,
  defaultTimezone: env('DEFAULT_TIMEZONE', 'UTC')!,
};

if (config.isLambda && config.authMode !== 'cognito') {
  // Never run an unauthenticated API in AWS.
  throw new Error('AUTH_MODE must be "cognito" when running in AWS Lambda');
}
