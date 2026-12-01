/** Skills are practices and concepts, tools are languages, frameworks and products, roles are the kind of job. */
export type KeywordCategory = "skill" | "tool" | "role";

export type Keyword = { term: string; category: KeywordCategory };

/** How much of a job description's vocabulary a CV covers. */
export type KeywordReport = {
  /** Percentage (0–100) of the job description's keywords found in the CV; null when it names none. */
  score: number | null;
  matched: Keyword[];
  missing: Keyword[];
};

type LexiconEntry = Keyword & {
  /** Spellings matched in any case. */
  aliases: string[];
  /** Spellings matched only with this exact case, for terms that are also everyday words ("React", "Spark"). */
  exact: string[];
  /** Case-sensitive regular expressions, for spellings that need context to tell apart. */
  patterns?: string[];
};

/** `term` and `aliases` match in any case; `exact` spellings only as written. */
const entry =
  (category: KeywordCategory) =>
  (term: string, aliases: string[] = [], exact: string[] = []): LexiconEntry => ({
    term,
    category,
    aliases: exact.includes(term) ? aliases : [term, ...aliases],
    exact,
  });
const role = entry("role");
const skill = entry("skill");
const tool = entry("tool");
/** A tool whose name is also an everyday word, so it only matches as capitalised. */
const namedTool = (term: string, aliases: string[] = []) => tool(term, [], [term, ...aliases]);

/** "Go" the language, not "Go beyond the basics": a capitalised "Go" followed by a lowercase word other than and/or. */
const GO_LANGUAGE = String.raw`Go(?!\s+(?!and\b|or\b)[a-z])`;

/** The vocabulary recognised in job descriptions. Terms render as written here. */
const LEXICON: LexiconEntry[] = [
  // Roles
  role("Software Engineering", ["software engineer", "software engineers", "software developer", "software developers", "software development"]),
  role("Full-Stack", ["full stack", "fullstack"]),
  role("Backend", ["back-end", "back end"]),
  role("Frontend", ["front-end", "front end"]),
  role("AI", ["artificial intelligence"], ["AI"]),
  role("Machine Learning", ["ML engineer", "ML engineering"]),
  role("Data Engineering", ["data engineer"]),
  role("Data Science", ["data scientist"]),
  role("DevOps"),
  role("MLOps"),
  role("Platform Engineering", ["platform engineer"]),
  role("Product Engineering", ["product engineer"]),
  role("Mobile", ["mobile app", "mobile development"]),
  // Skills
  skill("LLM", ["LLMs", "large language model", "large language models"]),
  skill("Generative AI", ["GenAI", "gen AI"]),
  skill("RAG", ["retrieval-augmented generation", "retrieval augmented generation"]),
  skill("AI Agents", ["agentic", "AI agent", "AI agents", "LLM agents"]),
  skill("Prompt Engineering", ["prompt design"]),
  skill("Fine-Tuning", ["fine tuning", "finetuning"]),
  skill("Embeddings", ["embedding"]),
  skill("Vector Search", ["vector database", "vector databases", "vector store", "semantic search"]),
  skill("NLP", ["natural language processing"]),
  skill("Computer Vision"),
  skill("Deep Learning"),
  skill("Data Pipelines", ["data pipeline", "ETL", "ELT"]),
  skill("Data Visualization", ["data visualisation", "dashboards", "dashboard"]),
  skill("Analytics"),
  skill("REST APIs", ["REST", "RESTful", "REST API"]),
  skill("API Design", ["API development", "APIs"]),
  skill("Microservices", ["microservice"]),
  skill("Distributed Systems"),
  skill("System Design"),
  skill("CI/CD", ["continuous integration", "continuous delivery", "continuous deployment"]),
  skill("Testing", ["unit testing", "test automation", "automated testing", "TDD"]),
  skill("Cloud", ["cloud infrastructure", "cloud-native"]),
  skill("Infrastructure as Code", ["IaC"]),
  skill("Automation", ["workflow automation"]),
  skill("Agile", ["scrum"]),
  skill("Web Scraping", ["scraping", "crawling"]),
  // Tools: languages
  tool("Python"),
  tool("TypeScript"),
  tool("JavaScript", ["ES6"]),
  namedTool("Java"),
  { ...tool("Golang"), patterns: [GO_LANGUAGE] },
  namedTool("Rust"),
  tool("C++"),
  tool("C#"),
  tool("Ruby"),
  tool("PHP"),
  tool("Kotlin"),
  namedTool("Swift"),
  tool("SQL"),
  tool("HTML", ["HTML5"]),
  tool("CSS", ["CSS3"]),
  // Tools: frameworks and libraries
  namedTool("React", ["React.js", "ReactJS"]),
  tool("Next.js", ["NextJS"]),
  tool("Vue", ["Vue.js", "VueJS"]),
  tool("Nuxt", ["Nuxt.js"]),
  tool("Angular"),
  tool("Svelte", ["SvelteKit"]),
  tool("Tailwind", ["TailwindCSS", "Tailwind CSS"]),
  tool("Node.js", ["NodeJS"], ["Node"]),
  namedTool("Express", ["Express.js", "ExpressJS"]),
  tool("NestJS"),
  tool("FastAPI"),
  tool("Django"),
  namedTool("Flask"),
  tool("Spring Boot"),
  tool("GraphQL"),
  tool("tRPC"),
  tool("Prisma"),
  tool("Drizzle"),
  tool("LangChain"),
  tool("LangGraph"),
  tool("LlamaIndex"),
  tool("OpenAI", ["OpenAI API", "OpenAI SDK", "GPT-4", "ChatGPT"]),
  tool("Anthropic", ["Claude"]),
  tool("Hugging Face", ["HuggingFace"]),
  tool("PyTorch"),
  tool("TensorFlow"),
  tool("scikit-learn", ["sklearn", "ScikitLearn"]),
  tool("Pandas"),
  tool("Polars"),
  tool("NumPy"),
  namedTool("Spark", ["PySpark", "Apache Spark"]),
  namedTool("Airflow"),
  tool("dbt"),
  tool("n8n"),
  tool("Zapier"),
  tool("Playwright"),
  tool("Selenium"),
  tool("Jest"),
  tool("Vitest"),
  tool("Cypress"),
  // Tools: data stores
  tool("PostgreSQL", ["Postgres"]),
  tool("MySQL"),
  tool("SQLite"),
  tool("MongoDB", ["Mongo"]),
  tool("Redis"),
  tool("Elasticsearch", ["OpenSearch"]),
  tool("Snowflake"),
  tool("BigQuery"),
  tool("Supabase"),
  tool("Firebase"),
  tool("Pinecone"),
  tool("pgvector"),
  tool("Kafka"),
  tool("RabbitMQ"),
  // Tools: infrastructure
  tool("Docker", ["containers"]),
  tool("Kubernetes", ["k8s"]),
  tool("Terraform"),
  tool("AWS", ["Amazon Web Services"]),
  tool("GCP", ["Google Cloud"]),
  tool("Azure"),
  tool("Vercel"),
  tool("Cloudflare"),
  tool("Linux"),
  tool("Git"),
  tool("GitHub Actions"),
  tool("Power BI", ["PowerBI"]),
  tool("Tableau"),
  namedTool("Excel"),
];

/** A spelling as a regular expression: special characters escaped, any whitespace between words (or after a hyphen). */
function spellingSource(spelling: string): string {
  return spelling
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/-/g, String.raw`-\s*`)
    .replace(/ /g, String.raw`\s+`);
}

/** Matches whole words only: "Java" does not match inside "JavaScript", "C++" keeps its pluses. */
function wordPattern(sources: string[], flags: string): RegExp {
  return new RegExp(String.raw`(?<![\w+#])(?:${sources.join("|")})(?![\w+#]|\.\w)`, flags);
}

/** A keyword and where it first appears in a text (-1: nowhere). */
type Matcher = Keyword & { indexIn: (text: string) => number };

function matcher({ term, category }: Keyword, patterns: RegExp[]): Matcher {
  return {
    term,
    category,
    indexIn: (text) => {
      const hits = patterns.map((p) => text.search(p)).filter((i) => i >= 0);
      return hits.length > 0 ? Math.min(...hits) : -1;
    },
  };
}

/** Longest spelling first, so "Next.js" wins over a shorter alternative at the same position. */
const sources = (spellings: string[]) => [...spellings].sort((a, b) => b.length - a.length).map(spellingSource);

const LEXICON_MATCHERS: Matcher[] = LEXICON.map(({ term, category, aliases, exact, patterns = [] }) => {
  const caseSensitive = [...sources(exact), ...patterns];
  return matcher({ term, category }, [
    ...(aliases.length > 0 ? [wordPattern(sources(aliases), "i")] : []),
    ...(caseSensitive.length > 0 ? [wordPattern(caseSensitive, "")] : []),
  ]);
});

/** Product names written the way products are: CamelCase ("FooBarDB") or with a ".js" suffix ("Widget.js"). */
const PRODUCT_NAME = /(?<![\w.+#@/])(?:[A-Za-z][a-z0-9]*[a-z0-9][A-Z][A-Za-z0-9]*|[A-Za-z][\w-]*\.js)(?![\w+#]|\.\w)/g;
/** CamelCase words that are sites, companies or credentials rather than tools a CV would list. */
const NOT_PRODUCTS = new Set(["linkedin", "youtube", "phd", "msc", "bsc", "iphone", "ipad", "whatsapp", "tiktok", "paypal", "mckinsey"]);

function unlistedProductNames(jobDescription: string): Matcher[] {
  const isListed = (name: string) => LEXICON_MATCHERS.some((m) => m.indexIn(name) === 0);
  const names = new Map<string, string>(); // lowercased → first spelling, so case variants count once
  for (const [name] of jobDescription.matchAll(PRODUCT_NAME)) {
    const key = name.toLowerCase();
    if (!names.has(key) && !NOT_PRODUCTS.has(key) && !isListed(name)) names.set(key, name);
  }
  return [...names.values()].map((name) => matcher({ term: name, category: "tool" }, [wordPattern([spellingSource(name)], "i")]));
}

/**
 * Score how well a CV's text covers a job description's keywords (skills, tools and role terms).
 * Keywords come from a built-in vocabulary with common alternative spellings ("Postgres" counts as
 * PostgreSQL), plus product names the vocabulary does not know. Each is listed once, in the order
 * the job description first mentions it.
 */
export function scoreKeywords(jobDescription: string, cvText: string): KeywordReport {
  const keywords = [...LEXICON_MATCHERS, ...unlistedProductNames(jobDescription)]
    .map((m) => ({ m, at: m.indexIn(jobDescription) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at)
    .map(({ m }) => m);

  const matched: Keyword[] = [];
  const missing: Keyword[] = [];
  for (const { term, category, indexIn } of keywords) {
    (indexIn(cvText) >= 0 ? matched : missing).push({ term, category });
  }
  const score = keywords.length === 0 ? null : Math.round((100 * matched.length) / keywords.length);
  return { score, matched, missing };
}
