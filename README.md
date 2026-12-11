# Agent Substrate on GKE: Stateful Agent Lab

This lab packages a small HTTP agent-session workload as an OCI image and runs
it as an Agent Substrate Actor on GKE. It demonstrates the core lifecycle:
one actor per session, a shared warm WorkerPool, and actor state surviving a
suspend/resume cycle.

The sample is intentionally model-free: it accepts a message and records the
turn in memory and on a durable volume. It is a runtime integration scaffold,
not an LLM-powered assistant. Add a model backend only after choosing an
egress/credential-injection design; do not put provider keys in the actor
image, environment, or ActorTemplate.

## Architecture

```text
Client
  │ kubectl ate proxy (authenticated ingress)
  ▼
atenet-router ── resumes as needed ──► gVisor Actor
                                          │
                                          ├── process memory snapshot
                                          └── durable /workspace volume
                    Actors share a small WorkerPool
```

Agent Substrate owns actor scheduling, sandboxing, snapshotting, and routing.
Kubernetes owns the control plane and the warm worker Pods. An `ActorTemplate`
is managed through the Substrate API (`kubectl ate`), not applied as a regular
Kubernetes object. This lab uses the upstream Counter demo's `counter` WorkerPool
as its small-cluster worker pool.

## Prerequisites

- A GCP project with billing and the permissions listed in the [GKE install
  guide](https://docs.cloud.google.com/kubernetes-engine/ai-ml/install-overview-substrate).
- GKE Standard, version 1.37 or later, with Dataplane V2; Autopilot is not
  supported.
- `gcloud`, `kubectl`, `gke-gcloud-auth-plugin`, Git, Go, Docker with Buildx,
  and `make`. Use a `kubectl` version within one minor release of the GKE
  cluster version; update the Google Cloud CLI components if needed.
- Authenticated `gcloud` and Application Default Credentials.

The GKE installer provisions billable resources (including a GKE cluster,
storage buckets, service accounts, IAM bindings, and monitoring resources).
Review the upstream installer and its cleanup instructions before continuing.
This lab does not provision or delete cloud resources automatically.

## Install Substrate and its sample WorkerPool

Use the maintained [GKE packaging repository](https://github.com/ai-on-gke/substrate-gke)
and follow its current setup guidance. For a reproducible local review, clone
it and run its non-mutating checks first:

```powershell
$ProjectRoot = (Get-Location).Path
$SubstrateSource = Join-Path $env:TEMP "substrate-gke"
git clone https://github.com/ai-on-gke/substrate-gke.git $SubstrateSource
Set-Location $SubstrateSource
gcloud auth application-default login
make doctor
make dry-run
Set-Location $ProjectRoot
```

When you are ready to create or modify GCP resources, use the upstream
`make run-demo` workflow. It installs Substrate and deploys the upstream
Counter demo, including the `ate-demo-counter` namespace/atespace and the
`counter` WorkerPool used below. Read the installer prompts carefully: its
resource changes are real and may incur charges. Choose **Build from source**
when prompted for images; the upstream Counter demo image is not part of the
pre-built release images, and this option creates the `ate-images` repository
used by the sample image commands below.

For an existing installation, skip the installer and confirm that the
`ate-demo-counter` atespace and `counter` WorkerPool exist. Install the
`kubectl ate` plugin and configure ingress for the client identity according
to the upstream [GKE README](https://github.com/ai-on-gke/substrate-gke).

## Build and publish the sample image

Run the following from this repository's root (not from the upstream
`substrate-gke` checkout). Replace the example values with your Artifact
Registry location and project:

```powershell
$Image = "REGION-docker.pkg.dev/PROJECT_ID/ate-images/stateful-agent:dev"
gcloud auth configure-docker REGION-docker.pkg.dev
docker build -t $Image .\agent
docker push $Image
```

The cluster must be authorized to pull the image. The upstream GKE installer
configures access for images in the repository it provisions; check the node
service account permissions if publishing elsewhere.

Edit [`actor-template.yaml`](actor-template.yaml) and replace its `image`
placeholder with the exact image URI you pushed. The template selects the
upstream `counter` WorkerPool and stores its durable state under `/workspace`.
Create it through the Substrate API:

```powershell
kubectl ate create actor-template -f .\actor-template.yaml
```

## Run and verify an actor

Create a dedicated actor session and start its local authenticated proxy:

```powershell
kubectl ate create actor demo-agent-1 -a ate-demo-counter --template stateful-agent
kubectl ate proxy actor demo-agent-1 -a ate-demo-counter
```

In another terminal, send one turn, suspend the actor synchronously, then send
a second turn to resume it:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:8000/ `
  -ContentType "application/json" -Body '{"message":"remember the blue deployment"}'
kubectl ate suspend actor demo-agent-1 -a ate-demo-counter --mode=sync
Invoke-RestMethod -Method Post -Uri http://localhost:8000/ `
  -ContentType "application/json" -Body '{"message":"what deployment did I mention?"}'
kubectl ate get actor demo-agent-1 -a ate-demo-counter
```

The response includes the in-process turn count and the durable file turn count.
After suspend/resume, both should continue rather than restart. The actor is
isolated by the configured gVisor sandbox; the sample does not expose a shell
or execute user-provided commands.

Delete the sample actor and template when finished:

```powershell
kubectl ate delete actor demo-agent-1 -a ate-demo-counter
kubectl ate delete actor-template stateful-agent -a ate-demo-counter
```

Deleting those objects does **not** remove the GKE cluster or other billable
resources. Use the teardown procedure printed by the upstream installer only
when you intend to remove the corresponding infrastructure.

## Local checks

From this directory:

```powershell
npm test --prefix .\agent
docker build -t stateful-agent:local .\agent
```

The GitHub Actions workflow runs the Node.js tests and builds the image without
cloud credentials or cluster access.

## Upstream references

- [Agent Substrate](https://github.com/agent-substrate/substrate)
- [Agent Substrate architecture](https://github.com/agent-substrate/substrate/blob/main/docs/concepts/architecture.md)
- [Upstream Counter demo](https://github.com/agent-substrate/substrate/tree/main/demos/counter)
- [GKE install overview](https://docs.cloud.google.com/kubernetes-engine/ai-ml/install-overview-substrate)
- [GKE packaging and installer](https://github.com/ai-on-gke/substrate-gke)
