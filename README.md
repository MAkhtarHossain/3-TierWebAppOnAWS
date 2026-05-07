# AWS 3-Tier Web Application

A fully functional 3-tier web application deployed on AWS, built with Kiro.

## Live Application

**URL:** https://d1nlhk5yfcl0i9.cloudfront.net

## Architecture

```
Browser → CloudFront → S3 (React SPA)
                    → ALB → ECS Fargate (Node.js API)
                                       → RDS MySQL
                                       → S3 (Portrait Images)
                                       → Rekognition (Face Detection)
                                       → Cognito (Authentication)
```

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Presentation | React 18 + TypeScript, hosted on S3 + CloudFront |
| Application | Node.js 20 + Express, running on ECS Fargate |
| Database | Amazon RDS MySQL 8.0 |
| Authentication | Amazon Cognito User Pool |
| Image Storage | Amazon S3 (SSE-S3 encrypted) |
| Portrait Validation | Amazon Rekognition (DetectFaces) |
| Infrastructure | AWS CloudFormation (5 stacks) |

## Features

- Sign up / sign in with email verification (Cognito)
- Submit contact information with a portrait photo
- Portrait validation — only human face photos accepted (Rekognition)
- View all registered contacts in a grid with thumbnails
- Full CRUD — view, edit, delete your own contact record
- Owner-only controls — only you can edit or delete your entry

## Project Structure

```
├── backend/                  # Node.js Express API
│   ├── src/
│   │   ├── controllers/      # Route handlers
│   │   ├── middleware/        # Auth (JWT), upload (multer)
│   │   ├── services/          # S3, RDS, Rekognition, portrait validator
│   │   ├── validators/        # Field validation
│   │   ├── utils/             # Typed error classes
│   │   └── db/                # Schema SQL + migration script
│   └── Dockerfile
├── frontend/                 # React TypeScript SPA
│   ├── src/
│   │   ├── pages/             # Dashboard, ContactForm, Details, Edit
│   │   ├── components/        # DeleteConfirmModal, ErrorBoundary, ProtectedRoute
│   │   ├── context/           # AuthProvider (Amplify v6)
│   │   └── api/               # Axios API client with token refresh
│   └── vite.config.ts
├── infra/
│   └── stacks/                # CloudFormation templates
│       ├── network.yaml       # VPC, subnets, NAT gateway
│       ├── security.yaml      # Security groups, IAM roles
│       ├── data.yaml          # S3, Cognito, Secrets Manager
│       ├── rds.yaml           # RDS MySQL
│       ├── app.yaml           # ECS Fargate, ALB
│       └── cdn.yaml           # CloudFront, SPA S3 bucket
├── buildspec.yml              # AWS CodeBuild spec (no local Docker needed)
└── .kiro/specs/               # Kiro spec documents (requirements, design, tasks)
```

## Deployment

### Prerequisites
- AWS CLI configured with valid credentials
- AWS account with permissions for CloudFormation, ECS, RDS, S3, Cognito, Rekognition

### Deploy Infrastructure (in order)

```bash
# 1. Network
aws cloudformation deploy --template-file infra/stacks/network.yaml \
  --stack-name aws3tier-dev-network --region us-east-1

# 2. Data (S3, Cognito, Secrets Manager)
aws cloudformation deploy --template-file infra/stacks/data.yaml \
  --stack-name aws3tier-dev-data \
  --parameter-overrides PrivateDataSubnetAZ1Id=<subnet-id-1> PrivateDataSubnetAZ2Id=<subnet-id-2> RdsSecurityGroupId=<sg-id> \
  --region us-east-1

# 3. Security (IAM roles, security groups)
aws cloudformation deploy --template-file infra/stacks/security.yaml \
  --stack-name aws3tier-dev-security \
  --parameter-overrides ImagesBucketArn=<bucket-arn> RdsSecretArn=<secret-arn> \
  --capabilities CAPABILITY_NAMED_IAM --region us-east-1

# 4. RDS MySQL
aws cloudformation deploy --template-file infra/stacks/rds.yaml \
  --stack-name aws3tier-dev-rds --region us-east-1

# 5. App (ECS Fargate + ALB)
aws cloudformation deploy --template-file infra/stacks/app.yaml \
  --stack-name aws3tier-dev-app \
  --parameter-overrides EcrImageUri=<ecr-image-uri> \
  --capabilities CAPABILITY_NAMED_IAM --region us-east-1

# 6. CDN (CloudFront + SPA bucket)
aws cloudformation deploy --template-file infra/stacks/cdn.yaml \
  --stack-name aws3tier-dev-cdn --region us-east-1
```

### Build & Deploy Backend (via AWS CodeBuild — no local Docker required)

```bash
# Zip and upload source
Compress-Archive -Path backend, buildspec.yml -DestinationPath source.zip -Force
aws s3 cp source.zip s3://<build-bucket>/source.zip

# Start build
aws codebuild start-build --project-name aws3tier-dev-build
```

### Deploy Frontend

```bash
cd frontend
npm install
npm run build
aws s3 sync dist/ s3://<spa-bucket>/ --delete
aws cloudfront create-invalidation --distribution-id <dist-id> --paths "/*"
```

### Run DB Migration

```bash
# Run as a one-off ECS task
aws ecs run-task --cluster aws3tier-dev-cluster \
  --task-definition aws3tier-dev-api \
  --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[<subnet>],securityGroups=[<sg>],assignPublicIp=DISABLED}" \
  --overrides '{"containerOverrides":[{"name":"api","command":["node","-e","require('"'"'./dist/db/migrate.js'"'"')"]}]}'
```

## Cost Estimate

| Service | Monthly Cost |
|---------|-------------|
| RDS MySQL t3.micro | ~$12 |
| ECS Fargate (2 tasks) | ~$15 |
| ALB | ~$8 |
| CloudFront + S3 | ~$2 |
| **Total** | **~$37/month** |

## Security

- All API endpoints require a valid Cognito JWT Access Token
- Images stored in private S3 bucket (no public access)
- RDS in private subnet (not internet-accessible)
- Parameterized SQL queries (no injection risk)
- Portrait images validated by Rekognition before storage
- TLS enforced on all connections

---

*Built with [Kiro](https://kiro.dev) — AI-powered development environment*
