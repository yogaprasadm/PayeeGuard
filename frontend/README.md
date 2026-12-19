# PayeeGuard AI — Frontend

**Trust Every Supplier. Verify Every Payment.**

AI-powered supplier payment fraud detection dashboard built with **React**, **Vite**, **Tailwind CSS**, **React Router**, and **Lucide React** to detect Business Email Compromise (BEC) attacks and fraudulent payment redirections.

Designed to connect to the **Python (Cloudflare Workers) + MySQL** backend API.

## Pages

- **Dashboard** (`/`): Total suppliers, total payment requests, safe transactions, suspicious transactions, pending verifications, risk distribution overview, recent payment activity, and risk alerts.
- **Supplier Management** (`/suppliers`): Searchable and filterable (status + bank code) directory of registered suppliers displaying ID, name, verified beneficiary name, masked bank account number (with reveal toggle), and IFSC, plus a detail slide-over drawer.
- **Add Supplier** (`/suppliers/register`): Form to register a trusted supplier with client-side validation.
- **Payment Verification** (`/payments/new`): Payment request form (supplier selection, invoice number, amount, beneficiary name, bank account number, IFSC, payment instructions) with a **Verify Payment** button and a live reference card of the selected supplier's verified details.
- **Verification Results** (`/payments/:id` & `/payments/result`): Flexible view rendering the live API response: risk score gauge, status (`SAFE`, `SUSPICIOUS`, `HIGH_RISK`, `PENDING_VERIFICATION`), detected warning flags, side-by-side credential comparison, AI explanation, recommended action, and whether independent verification is required.
- **Transaction History** (`/payments`): Searchable and status-filterable history of previous payment requests with risk scores, status badges, and click-through details.

## Backend API Integration

All backend requests are isolated in [src/services/api.js](src/services/api.js) and use the `VITE_API_URL` environment variable:

```env
VITE_API_URL=http://localhost:8787
VITE_USE_MOCK=false
```

### Integrated Endpoints

- `POST /api/suppliers`
- `GET /api/suppliers`
- `GET /api/suppliers/{id}`
- `POST /api/payments/verify`
- `GET /api/payments`
- `GET /api/dashboard/stats`

The service layer supports both camelCase and snake_case JSON keys for smooth compatibility with Python/MySQL responses.

### Temporary Mock Fallback

No fake AI detection logic runs in the frontend. When `VITE_API_URL` is left empty (or `VITE_USE_MOCK=true`), `src/services/api.js` serves static sample data from `src/services/mockData.js` and returns a clearly marked placeholder preview response for `POST /api/payments/verify` so UI development can proceed independently of the backend.

## Run Locally

```powershell
# 1. Install dependencies
npm install

# 2. Configure the backend URL
copy .env.example .env
# Edit .env -> VITE_API_URL=http://localhost:8787

# 3. Start development server (http://localhost:5173)
npm run dev

# 4. Build for production
npm run build
```

## Notes for Backend Integration

- Enable CORS on the Cloudflare Workers API for `http://localhost:5173` (and your deployed frontend origin).
- Return `status` as one of: `SAFE`, `SUSPICIOUS`, `HIGH_RISK`, or `PENDING_VERIFICATION`.
- Ensure `POST /api/payments/verify` returns `status`, `riskScore`, `flags`, `aiExplanation`, `recommendation`, and `requiresVerification`.
