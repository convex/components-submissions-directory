# Submitting Components

Submit your Convex component to the directory for review. After approval, it appears in the public directory.

## Prerequisites

Before submitting, you need:

1. **npm package** - Your component must be published to npm
2. **GitHub or GitLab repository** - Public source code repository on github.com or gitlab.com. Both hosts get the same treatment: preflight, README based content generation, issues list, and author avatar. Monorepo subdirectory URLs (`/tree/main/packages/x` or `/-/tree/main/packages/x`) are accepted
3. **Convex component structure** - Follow the [authoring guide](https://docs.convex.dev/components/authoring)

## Preflight checker

Before submitting, you can validate your repository at `/components/submit/check`. The preflight checker:

- Works signed in or signed out. The **Test** link in the header opens it for everyone
- Guests get 3 checks per hour per network, one at a time, with a site wide cap of 30 guest checks per hour. Admins can pause guest checks in Settings, which shows a sign in prompt instead
- Analyzes your GitHub or GitLab repository against the same review criteria used by admins. The input icon switches to the matching host logo as you type
- Shows 9 critical criteria that must pass for a valid component
- Shows 5 advisory recommendations that do not block approval
- Signed in users get 10 checks per hour per IP
- Caches results for 30 minutes per repository URL. Cached results do not count against either limit
- Reads the whole repo, so monorepos work. Paste the repo root or the component folder URL (`https://github.com/owner/repo/tree/main/packages/your-component`). A hint under the field shows which folder and branch will be checked, and the results say which folder was reviewed
- Best practice for monorepos: submit the component's folder URL, not the repo root. Use `https://github.com/daytona/integrations/tree/main/packages/convex`, not `https://github.com/daytona/integrations`. The directory reads the README from that folder, so your component page shows your component's README instead of the monorepo's. If you check a root URL, the results suggest the folder URL, and **Use folder URL** carries it to the submit form
- Adding the npm package name picks the matching package when a repo has more than one component
- If the URL points at a missing branch, an empty folder, or a repo with several components, you get a clear message with links to the right folders. Click **Check this one** to run the check on that folder. Signed in users are not charged for these
- Provides a "Continue to Submit" link when your repo passes. The submit form opens with your repository URL filled in

## Submission form

Navigate to `/components/submit`. If not signed in, you will be redirected to WorkOS for authentication.

### Required fields

| Field | Description |
|-------|-------------|
| Component Name | Display name for your component. As of Nov 28th, 2026, leave "Convex" out of the name. Only the Convex team uses "Convex" in official component names. |
| npm Package URL | Full URL to your npm package page |
| Repository URL | Link to your public GitHub or GitLab repo |
| Category | Select the best matching category |
| Short Description | One-line summary (displayed in cards) |
| Your Email | Auto-filled from your authenticated account |

### Optional fields

| Field | Description |
|-------|-------------|
| Demo URL | Live demo or documentation link |
| Tags | Comma-separated keywords |
| Video URL | YouTube or video embed URL |
| Logo | Square logo image (auto-generates thumbnail) |
| Your Name | Display name for attribution |
| Discord Username | For community contact |

## AI content generation

The submit form uses a v2 content generation workflow. After filling in the required fields:

1. Click "Generate Component Directory Content" to draft Description, Use cases, How it works, and a README preview
2. A warning modal appears before generation explaining the cooldown policy
3. The AI fetches your repository README (GitHub or GitLab), analyzes it with Convex docs context, and produces structured content
4. Each generated section is editable in a textarea before submission
5. Generated textareas are vertically resizable for longer editing sessions
6. A README preview helper explains whether content came from Convex include markers or the full README fallback

### Rate limiting

Content generation is limited to 5 times per hour per signed-in account. If you hit the limit, edit the current draft instead of regenerating. Admins are exempt from this limit.

## Checklist requirements

Before submitting, you must confirm:

1. **Read FAQ** - Reviewed the submission FAQ
2. **Guidelines compliance** - Component meets authoring guidelines
3. **Permission** - You have permission to submit this component

All three checkboxes must be checked to enable the submit button.

## After submission

1. **Pending status** - Your submission enters the review queue
2. **Auto AI review** - If enabled by admins, your submission moves to "In Review" and receives an automated AI review
3. **Review process** - The Convex team reviews your component
4. **Status update** - You can track status on your profile page

## Review timeline

Components are reviewed on a rolling basis. There is no guaranteed timeline, but most submissions are processed within a few business days.

## Editing submissions

After submitting, you can:

1. Go to your [profile page](/components/profile)
2. Find your submission in the list
3. Click "Edit" to open the dedicated full-page editor
4. Update fields, regenerate content, or edit the README preview
5. Submit changes for re-review if needed

## Security scan report

Each component on the submissions page has a "Security" button in the expanded action row (next to npm, Repo, Website, Demo). Clicking it opens a security report modal showing:

- Scan status (not scanned, safe, warnings, or alerts)
- Provider links to Socket.dev and Snyk
- Recommendations from the latest scan
- Contact author section linking to the repository's Issues page (GitHub or GitLab)

Security scans are run by admins. If a component has not been scanned, the modal shows a notice to review the repository manually.

## Submissions page pagination

The public submissions page at `/components/submissions` supports pagination:

| Setting | Options |
|---------|---------|
| Page size | 20, 40, or 60 items per page |
| Default | Configured by admins in Settings tab |
| Navigation | Previous/Next buttons at the bottom |

The default page size is controlled in the admin Settings panel under "Submit Listing Settings."

## Frequently asked questions

### Do contributors agree to any terms when submitting?

By submitting a component, you confirm that you have permission to submit it and that it complies with the directory guidelines. There is no formal contributor license agreement (CLA), license grant, or indemnification at this time. Components remain under their original open source license. Convex does not claim ownership of submitted components.

### How do I report a component for security issues, license violations, or IP infringement?

Contact Convex (email devx at convex) with the component name, the reason for the report, and any supporting details. The Convex team reviews every report and may remove, delist, or request changes. Urgent security issues are prioritized.

### Who decides if a component gets removed?

The Convex team makes the final call on all takedown requests. Components may be removed for security vulnerabilities, license violations, IP infringement, or guideline violations. The submitter is notified when a component is removed or delisted.

### What is the review flow from submission to listed?

Your component enters a pending queue, may receive an automated AI review, then gets a manual review by the Convex team. Approved components go live in the public directory. If changes are needed, you get notified and can update from your profile page. Most submissions are processed within a few business days.

## Common rejection reasons

- Missing or invalid npm package
- Repository not accessible
- Does not follow component structure (missing `convex.config.ts` or proper entry points)
- Missing documentation
- Security concerns
