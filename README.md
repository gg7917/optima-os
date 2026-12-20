# Optima OS

### Decision intelligence for the Atlassian ecosystem

Optima OS is a Forge-powered decision intelligence platform that connects strategic business commitments with operational execution, supporting evidence and human oversight.

Built for Atlassian Codegeist 2026.

## The Problem

Business decisions are often disconnected from the Jira work and Confluence documentation that support them. As delivery timelines change, original commitments can become outdated, creating missed deadlines, operational risks and fragmented accountability.

## The Solution

Optima OS connects decisions, delivery dependencies and organisational knowledge into a unified decision command centre.

## Key Features

- **Decision Registry:** Record business commitments, accountable owners, target dates and linked Jira issues.
- **Decision Drift Detection:** Identify discrepancies between business commitments and Jira delivery timelines.
- **Rovo Agent:** Analyze decision drift, explain business impact and draft proposed revisions.
- **Human-in-the-Loop Approvals:** Review, approve or reject proposed decision changes before applying them.
- **Context Graph:** Explore relationships between decisions, Jira issues, owners, Confluence documentation and drift alerts.
- **Confluence Integration:** Search, link and read accessible documents with evidence-based information extraction.
- **Teamwork Graph Integration:** Publish selected decisions following explicit approval.
- **Decision Dashboard:** Monitor risks, documentation coverage, approvals and recent activity.

## Technology Stack

- Atlassian Forge
- Forge UI Kit and React
- Atlassian Rovo
- Jira REST API
- Confluence REST API
- Atlassian Teamwork Graph
- Forge Key-Value Store
- JavaScript and Node.js

## Architecture

Optima OS uses Forge resolvers to connect its user interface with application storage and Atlassian services. Decisions are linked to delivery dependencies and supporting documents, while drift detection compares recorded commitments with Jira data.

Rovo assists with analysis and revision drafting. Human approval remains part of the decision revision workflow.

## Getting Started

### Prerequisites

- Node.js in a supported Forge runtime version
- Forge CLI
- An Atlassian Cloud development site with Jira and Confluence
- Appropriate permissions for the connected services

### Local Development

Install project dependencies:

```bash
npm ci
```

Run automated tests:

```bash
node --test tests/*.test.mjs
```

Validate the Forge application:

```bash
forge lint
```

Develop against a registered Forge application and an appropriate development environment.

### Installation for Judges

The application installation link and demonstration video are provided with the Codegeist submission.

After installation:

1. Open Optima OS within Jira.
2. Create or select a Jira issue.
3. Log a decision with an owner, target date and linked issue.
4. Review decision drift when the delivery timeline conflicts with the commitment.
5. Use the Optima OS Rovo agent to analyze drift and draft a revision.
6. Review the revision in Approvals.
7. Explore relationships in the Context Graph.
8. Search and link accessible Confluence documents.
9. Configure the Teamwork Graph connection if required, and explicitly approve decisions before publication.

## Security and Responsible AI

- Permission-aware access to Jira and Confluence records.
- Human approval for proposed decision revisions.
- Explicit publication approval for Teamwork Graph.
- On-demand Confluence document reading without persistent full-document storage.
- Evidence-based document extraction.

## Project Category

Apps for Business Teams

## License

The original project contributions are not currently offered under an open-source license. Third-party dependencies remain subject to their respective licenses.

## Developer

Gayathri

Built for Atlassian Codegeist 2026.