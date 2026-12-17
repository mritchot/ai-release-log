/** The frontier group and the scores it rests on.
 *
 *  A lab is in when its best model of the last 12 months matches or beats every
 *  model that was already out before then, within the margin of error. Scores:
 *  Epoch Capabilities Index, Epoch AI, CC BY. A lab joins at the first
 *  quarterly review it passes and leaves after it misses two in a row.
 *  `npm run frontier` applies the rule to the current scores and prints what
 *  would change here. */

export interface Standing {
  /** The lab's best model in the index. */
  model: string;
  score: number;
  /** The margin of error Epoch gives the score. */
  low: number;
  high: number;
  /** Reviews missed in a row. A lab with two is removed. */
  missed?: number;
}

/** When the scores were read: 17 December 2026. */
export const REVIEWED = Date.UTC(2026, 11, 17) / 1000;

/** The best model that was out 12 months before the review. */
export const BAR = { model: 'GPT-5.2 Pro', score: 157.27 };

/** Highest score first; the filters list the labs in this order. */
export const FRONTIER: Readonly<Record<string, Standing>> = {
  openai: { model: 'GPT-6.3 Astra', score: 175.08, low: 171.1, high: 179.63 },
  anthropic: { model: 'Claude Fable 5.2', score: 172.06, low: 168.99, high: 175.57 },
  google: { model: 'Gemini 4 Neon', score: 170.48, low: 167.4, high: 173.95 },
  meta: { model: 'Muse Wonder', score: 161.26, low: 159.17, high: 163.58 },
  kimi: { model: 'Kimi K3.1 Pro', score: 160.9, low: 158.82, high: 163.23 },
  tencent: { model: 'Hy4', score: 160.57, low: 158.22, high: 163.12 },
  alibaba: { model: 'Qwen4-Max', score: 159.75, low: 157.61, high: 162.08 },
  deepseek: { model: 'DeepSeek V4.1 Flash 1017', score: 158.89, low: 156.81, high: 161.13 },
  'thinking-machines': { model: 'Inkling 2 Small', score: 158.87, low: 156.43, high: 161.53 },
  amazon: { model: 'Amazon Ergo', score: 157.71, low: 155.45, high: 160.16 },
  spacexsi: { model: 'Grok 4.6', score: 157.68, low: 155.79, high: 159.73 },
  zai: { model: 'GLM-5.3', score: 156.97, low: 155.08, high: 159.06 },
  mistral: { model: 'Mistral Large 4', score: 154.91, low: 152.47, high: 157.39 },
};
