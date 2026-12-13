import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/toast";
import AgendaPage from "../pages/immo/AgendaPage";
import ImmoHomePage from "../pages/immo/ImmoHomePage";
import LeadsPage from "../pages/immo/LeadsPage";
import ResourcesPage from "../pages/immo/ResourcesPage";
import StatsPage from "../pages/immo/StatsPage";

const appt = { id: "a1", kind: "visit", status: "requested", starts_at: "2099-01-05T09:00:00Z", ends_at: "2099-01-05T09:45:00Z", hold_expires_at: "2099-01-05T08:00:00Z",
  address: null, notes: null, has_photo: false, client: { name: "Jean", phone: "+237677000000" }, resource: { id: "r1", name: "Agent A" }, item: { name: "Studio", reference: "IMMO-001" } };
const answers: [string, unknown][] = [
  ["/immo/home", { today: [appt], to_confirm: 1, new_leads: 2, waiting_messages: 3 }], ["/immo/appointments", { appointments: [], pending: [appt] }],
  ["/immo/stats", { conversations: 5, visit_requests: 4, interventions: 1, confirmed: 2 }], ["/resources", []], ["/leads", []]
];
vi.mock("../lib/api", () => ({
  api: { get: async (p: string) => answers.find(([k]) => p.startsWith(k))![1], post: vi.fn(), patch: vi.fn(), del: vi.fn() },
  errorMessage: () => "erreur"
}));
const show = (el: React.ReactElement) => render(<MemoryRouter><ToastProvider>{el}</ToastProvider></MemoryRouter>);

describe("écrans Immoservice", () => {
  beforeEach(() => vi.clearAllMocks());
  it("accueil : rendez-vous du jour et compteurs", async () => { show(<ImmoHomePage />); expect(await screen.findByText(/IMMO-001/)).toBeTruthy(); expect(screen.getByText("Nouveaux prospects")).toBeTruthy(); });
  it("agenda : la demande à confirmer propose « Confirmer »", async () => { show(<AgendaPage />); expect(await screen.findByRole("button", { name: "Confirmer" })).toBeTruthy(); });
  it("prospects, équipe et statistiques s'affichent", async () => {
    show(<><LeadsPage /><ResourcesPage /><StatsPage /></>);
    expect(await screen.findByText("Aucun prospect")).toBeTruthy();
    expect(await screen.findByText("Demandes de visite")).toBeTruthy();
  });
});
