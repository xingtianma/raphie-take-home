import "dotenv/config";

export const config = {
  openaiApiKey: process.env.OPENAI_API_KEY,
  openaiModel: process.env.OPENAI_MODEL || "gpt-5.6",
  companyAnalysisUrl:
    process.env.COMPANY_ANALYSIS_URL ||
    "https://code-challenge-basic-463015353641.us-central1.run.app/company-analysis",
  companyAnalysisTimeoutMs:
    Number(process.env.COMPANY_ANALYSIS_TIMEOUT_MS) || 15000,
  companyAnalysisBudgetMs:
    Number(process.env.COMPANY_ANALYSIS_BUDGET_MS) || 30000,
  openaiTemperature: process.env.OPENAI_TEMPERATURE
    ? Number(process.env.OPENAI_TEMPERATURE)
    : undefined,
};

export function assertConfig() {
  if (!config.openaiApiKey) {
    throw new Error("Missing OPENAI_API_KEY.");
  }
}
