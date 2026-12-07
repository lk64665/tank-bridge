# TankBridge

A lead-intake site for plastic construction water tanks. Contractors submit requirements and manufacturers submit supply enquiries. Both go to an owner-only inbox. This is not a store, an inventory promise, or a confirmed matchmaking network.

## Layout

- `frontend/`: static, accessible public site and dashboard, built for Vercel.
- `backend/`: Node.js 24 HTTP API. SQLite for local development; PostgreSQL required in production.
- `render.yaml`: Render blueprint for the web service. Supply your PostgreSQL connection string when applying it.

## Run locally

Start the API from `backend/` with `ADMIN_TOKEN=local-demo-key npm start`. No dependency install is needed for SQLite mode. In another terminal, from `frontend/`, run the following:

```sh
TANKBRIDGE_API_URL=http://localhost:4000 TANKBRIDGE_INTAKE_OPEN=true node build.mjs
python3 -m http.server 8080 --directory dist
```

Open http://localhost:8080. The owner inbox is at http://localhost:8080/admin.html. Run `npm test` in `backend/` for a local test of both enquiry types and dashboard access controls.

## Deploy

1. Link the GitHub repo to Vercel with the root directory set to `frontend`. Use the included `vercel.json`.
2. Connect the same repository to Render and create a web service from the blueprint. Set `FRONTEND_ORIGIN` to the canonical Vercel HTTPS origin (no trailing slash), and `DATABASE_URL` to a privately held PostgreSQL connection string. Render generates `ADMIN_TOKEN`; retrieve it only from the Render dashboard, never from the code or chat. Choose a database with the persistence and retention you need.
3. When Render’s `/health` returns `{"ok":true}`, set `TANKBRIDGE_API_URL` on the Vercel frontend project to the HTTPS Render API origin and set `TANKBRIDGE_INTAKE_OPEN=true` only when public intake is ready. Redeploy. Use the canonical frontend configured in Render; preview origins are not accepted by default.
4. Send one buyer and one supplier enquiry. At `/admin` enter the Render key and verify both arrive. The dashboard lists the latest 100 enquiries.

No automatic email, delivery guarantees, or payments are included. Review enquiries in the dashboard and reply using the contact details the person voluntarily provided.

For a no-cost, owner-only smoke test, Render can use `render.preview.yaml`. This deployment rejects public submissions and uses a temporary 30-day free database. Do not use it for real enquiries. Use the standard `render.yaml` with durable storage for a public launch.
