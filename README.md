# CampusPair — Predictive Roommate Matching & Accommodation System

**CampusPair** is a web-based campus accommodation portal that replaces random hostel room allocation with lifestyle profiling, **K-Means clustering**, and **weighted Euclidean distance** scoring. By analyzing student habits (sleep schedule, cleanliness, study environment, visitor tolerance, and noise level), the platform pairs compatible students and helps hostel coordinators minimize roommate conflicts.

---

## Core Features

- **Role-Based Authentication:** Secure student and admin login/registration powered by **Supabase Auth** and PostgreSQL with Row Level Security (RLS).
- **Lifestyle & Personality Profiling (`quiz.html`):** Interactive slider questionnaire that converts raw `1–5` habit inputs into normalized `[0.00 – 1.00]` feature vectors in real time.
- **Live Matching Engine (`js/matcher.js`):** Pure Vanilla JavaScript implementation of hard-constraint filtering (same gender & hostel tier), K-Means clustering, weighted compatibility scoring, and plain-English match explanations.
- **Student Match Dashboard (`dashboard.html`):** Displays ranked roommate cards with animated compatibility rings, habit alignment bars, search/score filters, conflict warnings, and live roommate request actions (`match_requests` table).
- **Admin Allocation Portal (`admin.html`):** Provides overall *Campus Harmony Score*, cluster distribution bars, greedy auto-pairing room allocations saved to the `rooms` table, and automatic conflict flagging (`< 65%` compatibility).
- **Defense Evaluation Script (`evaluate.js`):** Standalone Node.js script that benchmarks CampusPair's predictive pairing against 100 trials of random room assignment.

---

## Tech Stack

- **Frontend:** Pure HTML5, CSS3 (custom dark design system), and Vanilla JavaScript (zero build tools or frameworks required)
- **Backend & Database:** [Supabase](https://supabase.com/) (PostgreSQL + Authentication + Row Level Security via CDN)
- **Algorithm:** K-Means Clustering & Weighted Euclidean Distance (runs natively in the browser)
- **Hosting:** GitHub + Netlify / GitHub Pages

---

## Folder Structure

```text
campuspair/
├── index.html          # Landing page & Log In / Register portal
├── quiz.html           # Lifestyle & personality profiling form
├── dashboard.html      # Student matches, compatibility rings & requests
├── admin.html          # Hostel coordinator panel, clusters & auto-pairing
├── evaluate.js         # Node.js script: CampusPair vs. Random assignment
│
├── css/
│   └── style.css       # Shared design system, variables & responsive layouts
│
├── js/
│   ├── config.js       # Supabase client setup (CDN)
│   ├── auth.js         # Login, signup, role-based redirect & logout
│   ├── matcher.js      # Normalization, K-Means clustering & scoring math
│   ├── quiz.js         # Live vector preview & Supabase preference saving
│   ├── dashboard.js    # Match rendering, filtering & request management
│   └── admin.js        # Auto-pairing, harmony KPIs & room persistence
│
└── data/
    └── seed.json       # Sample student dataset for testing & evaluation