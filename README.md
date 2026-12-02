# Admin Panel — Operations & Inventory Console

A real-time admin dashboard built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, and the **Firebase Web SDK** (Authentication + Cloud Firestore) for managing orders, dealer approvals, service desk tickets, and product inventory alongside a customer/dealer mobile app.

---

## Quick Navigation

- [Architecture & Flow](#-architecture--flow)
- [Quick Start (5-Minute Setup)](#-quick-start-5-minute-setup)
- [Admin User Setup Checklist](#-admin-user-setup-checklist)
- [Pages & Interactive Feature Guide](#-pages--interactive-feature-guide)
- [Firestore Collections Reference](#-firestore-collections-reference)
- [Project Structure](#-project-structure)
- [Scripts & Testing](#-scripts--testing)
- [Troubleshooting](#-troubleshooting)

---

## Architecture & Flow

### 1. Admin Auth & Route Protection

Every route except `/login` is wrapped by `AuthProvider` (`context/AuthContext.tsx`). Signing in alone is not enough—the user's Firestore document at `users/{uid}` must have `role == "admin"`.

```mermaid
flowchart TD
    A[User visits any route] --> B{Route is /login?}
    B -- Yes --> C{Already verified admin?}
    C -- Yes --> D[Redirect to /]
    C -- No --> E[Show Login Form]
    E --> F[signInWithEmailAndPassword]
    F --> G[Read Firestore users/uid]
    G --> H{doc exists & role == admin?}
    H -- Yes --> D
    H -- No --> I[signOut + Show Access denied]
    B -- No --> J{Authenticated admin?}
    J -- Yes --> K[Render DashboardShell + Page]
    J -- No --> L[Redirect to /login]
```

### 2. Order Cancellation Transaction Flow

Updating an order to `Cancelled` uses an atomic Firestore `runTransaction` (`lib/orders.ts`) so stock cannot be restored twice even under concurrent clicks or repeat status edits.

```mermaid
sequenceDiagram
    participant Admin
    participant UI as Orders Page / Drawer
    participant FS as Firestore Transaction
    Admin->>UI: Change status to "Cancelled"
    UI->>FS: Read orders/{orderId}
    alt status == "Cancelled" or stockRestored == true
        FS-->>UI: Skip stock update (idempotent)
    else Active order
        FS->>FS: Read all products/{productId}
        FS->>FS: Add item quantity back to stock
        FS->>FS: Set status="Cancelled", stockRestored=true
        FS-->>UI: Commit atomically
    end
```

---

## Quick Start (5-Minute Setup)

### Step 1: Install dependencies

```bash
npm install
```

### Step 2: Configure Firebase environment variables

Create or edit `.env.local` in the project root using your Firebase Web App config (`NEXT_PUBLIC_FIREBASE_*`):

```env
NEXT_PUBLIC_FIREBASE_API_KEY=your_api_key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=1234567890
NEXT_PUBLIC_FIREBASE_APP_ID=1:1234567890:web:abcdef123456
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=G-XXXXXXXXXX
```

> [!IMPORTANT]
> Never paste raw JavaScript object syntax (`apiKey: "..."`) into `.env.local`. Each variable must use `KEY=VALUE` format and start with `NEXT_PUBLIC_FIREBASE_` so Next.js exposes it to `lib/firebase.ts`.

### Step 3: Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Unauthenticated visitors are redirected automatically to `/login`.

---

## Admin User Setup Checklist

If login shows **"Invalid email or password"** or **"Access denied"**, verify all items below in your Firebase Console:

- [ ] **Authentication → Sign-in method**: **Email/Password** provider is enabled.
- [ ] **Authentication → Users**: Your admin account exists (copy its **User UID**).
- [ ] **Firestore Database → `users` collection**: A document exists with **Document ID = that User UID**.
- [ ] **Admin role field**: That `users/{uid}` document has `role` set to `"admin"` (string).

---

## Pages & Interactive Feature Guide

Click any section below to expand detailed behavior and file locations.

<details>
<summary><strong>1. Login Page (<code>/login</code>) — Email/Password + Role Gate</strong></summary>

- **File**: `app/login/page.tsx`
- **Auth Logic**: `context/AuthContext.tsx` + `lib/firebaseErrors.ts`
- **Features**:
  - Email and password validation with show/hide password toggle.
  - Loading state during authentication and Firestore role lookup.
  - Friendly Firebase error messages (invalid credentials, disabled user, rate limit, network error).
  - Non-admin accounts are signed out immediately and shown **`Access denied`**.

</details>

<details>
<summary><strong>2. Dashboard (<code>/</code>) — Real-Time KPI Stat Cards</strong></summary>

- **File**: `app/(dashboard)/page.tsx`
- **Card Component**: `components/StatCard.tsx`
- **Live `onSnapshot` Metrics**:
  - **Total Orders**: Total count from `orders`.
  - **Today's Orders**: Orders placed on the current local calendar day.
  - **Pending Dealers**: Documents in `users` where `role == "dealer"` and status is pending.
  - **Total Revenue**: Cumulative order revenue formatted in `₹` (`INR`).
  - **Low Stock Products**: Products where `stock < 15`, plus a live watchlist panel sorted from lowest stock up.

</details>

<details>
<summary><strong>3. Orders (<code>/orders</code>) — Live Order Stream, Drawer & Stock Restore</strong></summary>

- **Files**: `app/(dashboard)/orders/page.tsx`, `components/OrderDetailDrawer.tsx`, `components/OrderBadges.tsx`, `lib/orders.ts`
- **Features**:
  - Subscribes to `orders` ordered by `createdAt desc` with a pulsing **Live** badge.
  - Highlights newly arrived mobile app orders for 5 seconds with a **NEW** tag.
  - Table columns: short order ID, customer name, role badge (`Customer` / `Dealer`), items count, total in `₹`, payment method, status badge, date/time, and inline status selector.
  - Multi-filter bar: search by order ID or customer name + filter by status + filter by role.
  - Slide-over detail drawer on row click showing line-item images/quantities, delivery address, and payment metadata.
  - Exact order statuses: `Placed`, `Confirmed`, `Shipped`, `Delivered`, `Cancelled`.
  - Selecting `Cancelled` runs a Firestore transaction that sets `status: "Cancelled"`, `stockRestored: true`, and restores each item's `quantity` to `products/{productId}` once only.

</details>

<details>
<summary><strong>4. Dealers (<code>/dealers</code>) — Pending / Approved / Rejected Workflow</strong></summary>

- **File**: `app/(dashboard)/dealers/page.tsx`
- **Features**:
  - Real-time query on `users` where `role == "dealer"`.
  - Tabs with live counts: **Pending**, **Approved**, **Rejected**, plus name/email search.
  - **Approve** updates `{ approved: true, status: "approved" }` via `updateDoc`.
  - **Reject** updates `{ approved: false, status: "rejected" }` via `updateDoc`.

</details>

<details>
<summary><strong>5. Service Desk (<code>/service</code>) — Real-Time Support Tickets</strong></summary>

- **File**: `app/(dashboard)/service/page.tsx` (also redirects `/service-desk` → `/service`)
- **Features**:
  - Real-time subscription to the `services` collection showing `userId`, `userName`, `productName`, `issue`, `date`, and `status`.
  - Search and status filtering.
  - Inline status updates (`Pending`, `In Progress`, `Completed`) persisted via `updateDoc`.

</details>

<details>
<summary><strong>6. Products (<code>/products</code>) — Inline Price & Stock Editor</strong></summary>

- **File**: `app/(dashboard)/products/page.tsx`
- **Features**:
  - Real-time table of `products` displaying image thumbnail, name, category, retail price (`₹`), wholesale price (`₹`), and stock badge (highlighted red when `< 15`).
  - Click **Edit** on any row to edit retail price, wholesale price, and stock inline (`Enter` to save, `Escape` to cancel), persisted via `updateDoc`.

</details>

---

## Firestore Collections Reference

| Collection | Key Fields Read / Written | Used By |
| :--- | :--- | :--- |
| `users` | `role` (`"admin"` / `"dealer"`), `name`, `email`, `approved` (`boolean`), `status` (`"pending"` / `"approved"` / `"rejected"`), `createdAt` | Auth Guard, Dashboard, Dealers |
| `orders` | `customerName`, `userRole`, `items[]` (`productId`, `name`, `quantity`, `price`, `imageUrl`), `totalAmount`, `paymentMethod`, `status`, `stockRestored`, `shippingAddress`, `createdAt` | Dashboard, Orders |
| `services` | `userId`, `userName`, `productName`, `issue`, `date` / `createdAt`, `status` (`"Pending"` / `"In Progress"` / `"Completed"`) | Service Desk |
| `products` | `name`, `category`, `imageUrl`, `retailPrice` (or `price`), `wholesalePrice` (or `dealerPrice`), `stock` (or `quantity`) | Dashboard, Orders (cancel restore), Products |

---

## Project Structure

```text
admin-panel/
├── app/
│   ├── (dashboard)/
│   │   ├── layout.tsx           # Shared sidebar shell layout
│   │   ├── page.tsx             # Dashboard (/)
│   │   ├── orders/page.tsx      # Orders (/orders)
│   │   ├── dealers/page.tsx     # Dealers (/dealers)
│   │   ├── service/page.tsx     # Service Desk (/service)
│   │   ├── service-desk/page.tsx# Redirects to /service
│   │   └── products/page.tsx    # Products (/products)
│   ├── login/page.tsx           # Admin login (/login)
│   ├── layout.tsx               # Root layout with AuthProvider
│   └── globals.css              # Tailwind CSS v4 styles
├── components/
│   ├── ActionBanner.tsx         # Success/error toast banner
│   ├── DashboardShell.tsx       # Responsive sidebar + mobile drawer + logout
│   ├── LiveBadge.tsx            # Pulsing real-time indicator
│   ├── OrderBadges.tsx          # Colored order status & role pills
│   ├── OrderDetailDrawer.tsx    # Slide-over order inspection drawer
│   └── StatCard.tsx             # KPI metric card with skeleton/error states
├── context/
│   └── AuthContext.tsx          # Firebase auth state & route guard
├── lib/
│   ├── firebase.ts              # Firebase App, Auth, and Firestore init
│   ├── firebaseErrors.ts        # Friendly Auth & Firestore error mapper
│   ├── firestoreUtils.ts        # Date, currency (₹), and field normalizers
│   └── orders.ts                # Order normalization & cancel transaction
├── __tests__/                   # Vitest + React Testing Library suites
│   ├── auth.test.tsx
│   ├── dashboard.test.tsx
│   ├── dealers.test.tsx
│   └── orders.test.tsx
├── vitest.config.mts
└── vitest.setup.ts
```

---

## Scripts & Testing

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Next.js dev server with Turbopack |
| `npm test` | Run Vitest + React Testing Library test suite (`vitest run`) |
| `npx tsc --noEmit` | Run TypeScript type checking |
| `npm run lint` | Run ESLint (`eslint-config-next`) |
| `npm run build` | Build production bundle (`next build`) |
| `npm run start` | Start production server |

---

## Troubleshooting

<details>
<summary><strong>Seeing "Invalid email or password" on /login?</strong></summary>

1. Verify Email/Password auth is enabled in Firebase Console → **Authentication → Sign-in method**.
2. Confirm the account exists in **Authentication → Users** and the password matches.
3. Confirm `.env.local` points to the intended `NEXT_PUBLIC_FIREBASE_PROJECT_ID`.

</details>

<details>
<summary><strong>Seeing "Access denied" after signing in?</strong></summary>

The user authenticated in Firebase Auth, but `users/{uid}` either does not exist in Firestore or its `role` field is not `"admin"`. Create/update `users/{uid}` in Firestore with `role: "admin"`.

</details>

<details>
<summary><strong>Permission errors on Orders, Dealers, Service Desk, or Products?</strong></summary>

Check your Firestore Security Rules to ensure authenticated admin users (`users/{request.auth.uid}.data.role == 'admin'`) have read/write permissions on `users`, `orders`, `services`, and `products`.

</details>
