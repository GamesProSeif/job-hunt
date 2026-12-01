import { describe, expect, it } from "vitest";
import { scoreKeywords } from "./keywords";

const jobDescription = `
Senior Full-Stack Engineer (AI)

We're hiring a full stack engineer to build LLM-powered products. You will ship features end to end
with TypeScript, React and Node.js on a Postgres database, and build retrieval-augmented generation
(RAG) pipelines in Python. Experience with Docker and AWS is a plus.
`;

const cvText = `Ada Lovelace
Full-Stack Engineer
Built an LLM-backed RAG assistant with Python, LangChain and PostgreSQL; frontend in React.
Languages: Python, TypeScript, SQL`;

describe("scoreKeywords", () => {
  const report = scoreKeywords(jobDescription, cvText);

  it("lists the job description's keywords the CV has, in the order the job description mentions them", () => {
    expect(report.matched).toEqual([
      { term: "Full-Stack", category: "role" },
      { term: "LLM", category: "skill" },
      { term: "TypeScript", category: "tool" },
      { term: "React", category: "tool" },
      { term: "PostgreSQL", category: "tool" },
      { term: "RAG", category: "skill" },
      { term: "Python", category: "tool" },
    ]);
  });

  it("lists the keywords the CV is missing", () => {
    expect(report.missing).toEqual([
      { term: "AI", category: "role" },
      { term: "Node.js", category: "tool" },
      { term: "Docker", category: "tool" },
      { term: "AWS", category: "tool" },
    ]);
  });

  it("scores coverage as the percentage of keywords matched", () => {
    expect(report.score).toBe(64); // 7 of 11
  });

  it("does not match a keyword inside a longer word", () => {
    const java = scoreKeywords("We use Java and Go.", "Expert in JavaScript.");
    expect(java.missing).toContainEqual({ term: "Java", category: "tool" });
    expect(java.matched).toEqual([]);
  });

  it("picks up product names it does not know from how they are written", () => {
    const report = scoreKeywords("You'll work with FooBarDB and Widget.js daily.", "Used FooBarDB.");
    expect(report.matched).toEqual([{ term: "FooBarDB", category: "tool" }]);
    expect(report.missing).toEqual([{ term: "Widget.js", category: "tool" }]);
  });

  it("matches multi-word terms however the lines wrap", () => {
    const report = scoreKeywords("Experience with machine\nlearning and distributed systems.", "Built distributed\nsystems and Machine Learning models.");
    expect(report.matched).toEqual([
      { term: "Machine Learning", category: "role" },
      { term: "Distributed Systems", category: "skill" },
    ]);
  });

  it("names the role from common job titles", () => {
    expect(scoreKeywords("Senior Software Engineer", "Software developer").matched).toEqual([
      { term: "Software Engineering", category: "role" },
    ]);
  });

  it("does not mistake everyday words, sites or credentials for keywords", () => {
    const jd = "Go beyond the basics with our recruiting agents. Apply on LinkedIn or YouTube; a PhD is a plus. See acme.ai.";
    expect(scoreKeywords(jd, cvText)).toEqual({ score: null, matched: [], missing: [] });
    expect(scoreKeywords("We write Go and Rust.", "").missing).toContainEqual({ term: "Golang", category: "tool" });
  });

  it("does not count a GitHub profile link as knowing Git", () => {
    expect(scoreKeywords("Strong Git skills", "GitHub: github.com/ada").missing).toEqual([{ term: "Git", category: "tool" }]);
  });

  it("lists an unlisted product name once, whatever its case", () => {
    expect(scoreKeywords("NeoGraphDB, or NeoGraphDb", "").missing).toEqual([{ term: "NeoGraphDB", category: "tool" }]);
  });

  it("has no score when the job description names no keywords", () => {
    expect(scoreKeywords("We are a friendly team.", cvText)).toEqual({ score: null, matched: [], missing: [] });
  });
});
