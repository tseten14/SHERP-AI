/**
 * Questions a person might ask later.
 *
 * The four at the top are everyday versions. The longer list is the workbook,
 * grouped in plain names. None of them produce a forecast.
 */
import studyQuestions from "@/data/study-questions.json";

export interface StudyQuestion {
  group: string;
  ask: string;
  need: string[];
}

export const FEATURED_QUESTIONS: StudyQuestion[] = [
  {
    group: "Land and forests",
    ask: "What happens to rural incomes if more farms plant trees?",
    need: ["Farm incomes", "Where the trees were planted", "How many people farm there"],
  },
  {
    group: "Energy",
    ask: "What happens to emissions and power prices if solar power doubles?",
    need: ["How much solar power exists", "Power prices", "Emissions from electricity"],
  },
  {
    group: "Transport",
    ask: "What happens to travel if fuel subsidies are cut?",
    need: ["Fuel prices", "How people travel", "What households spend on fuel"],
  },
  {
    group: "Money",
    ask: "Which project cuts the most emissions for the money spent?",
    need: ["What each project costs", "Emissions each project avoids", "A fair way to compare them"],
  },
];

export const ANSWERABLE_QUESTION = {
  ask: "Where do the government’s emissions numbers and the independent estimate disagree?",
  note: "The dashboard shows the country’s climate promise next to an independent emissions estimate. It does not say which figure is right. The government’s own inventory is not connected, so this is not a calculated disagreement.",
  href: "/dashboard",
};

export const MORE_QUESTIONS = studyQuestions as StudyQuestion[];

export const QUESTION_GROUPS = [
  "Energy",
  "Transport",
  "Land and forests",
  "Industry",
  "Waste",
  "Buildings",
  "Preparing for climate shocks",
  "Money",
] as const;
