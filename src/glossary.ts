// Local vocabulary help. Lesson-specific claims still come from the pinned evidence.
const terms = [
  [
    "Argo Events",
    "Argo Events listens for events and triggers an action. For example, a message arriving in RabbitMQ can trigger an HTTP request to a service.",
  ],
  [
    "Argo Workflows",
    "A tool that runs a series of container jobs in Kubernetes. Each job can wait for earlier jobs to finish.",
  ],
  [
    "Argo CD|ArgoCD",
    "A deployment tool that compares a Kubernetes cluster with the configuration in Git. A sync applies the changes needed to bring them into line.",
  ],
  [
    "RabbitMQ",
    "A message broker. It routes messages to queues so the sender can move on while another service processes them.",
  ],
  [
    "message broker",
    "Software that receives messages from producers and routes them to consumers.",
  ],
  [
    "asynchronous",
    "The sender can continue before the receiver finishes the work.",
  ],
  ["synchronous", "The caller waits for a result before continuing."],
  [
    "webhook|webhooks",
    "An HTTP request that one system sends to another when something happens, such as a payment changing status.",
  ],
  [
    "HTTP",
    "A protocol for requests and responses. A client sends a request to a server, which replies with a status and sometimes data.",
  ],
  [
    "API",
    "An interface that tells other software which operations it can request and what results to expect.",
  ],
  [
    "Temporal",
    "A system that records a workflow’s progress so the application can resume after a worker restarts.",
  ],
  [
    "idempotency",
    "Repeating the same operation has the same effect as running it once. This makes retries safer.",
  ],
  [
    "domain boundary",
    "The line around a business area’s responsibilities. It tells you which team or component owns a decision.",
  ],
  [
    "Kubernetes|K8s",
    "A system that runs containers across machines and replaces failed instances to keep applications running.",
  ],
  [
    "ECR",
    "Amazon Elastic Container Registry stores container images so deployment systems can retrieve the version they need.",
  ],
  [
    "image tag|image tags",
    "A label for a container image. A deployment can use it to choose which build to run.",
  ],
  [
    "GitOps",
    "A deployment practice where Git records the desired configuration and software brings the running system into line with it.",
  ],
  [
    "CI",
    "Continuous integration runs automated builds and checks as developers change code.",
  ],
  [
    "PR|pull request",
    "A proposed change that teammates can review and test before merging it.",
  ],
] as const;

const definitions = new Map(
  terms.flatMap(([names, meaning]) =>
    names.split("|").map((name) => [name.toLowerCase(), meaning] as const),
  ),
);

export function definition(term: string) {
  return definitions.get(term.toLowerCase());
}

// Match complete terms, leaving identifiers such as RabbitMqEventPublisher alone.
const pattern = new RegExp(
  "(?<![\\w./-])(?:" +
    Array.from(definitions.keys()).join("|") +
    ")(?![\\w/-])",
  "gi",
);
export function glossaryTerms(sentence: string) {
  return Array.from(sentence.matchAll(pattern))
    .filter(
      (match) => match[0].length > 3 || match[0] === match[0].toUpperCase(),
    )
    .map((match) => ({ term: match[0], start: match.index }));
}
