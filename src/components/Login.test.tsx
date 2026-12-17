// The sign-in screen is the hub's public homepage, and outside providers that review the hub
// (Google, Intuit) look on it for links to the privacy policy and the terms. This holds those
// two links in place under the credit.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../services/supabase.ts", () => import("../test/mocks/supabase.ts"));
vi.mock("../services/auth.ts", () => import("../test/mocks/auth.ts"));

import Login from "./Login.tsx";

describe("Login", () => {
  it("links to the privacy policy and the terms from the sign-in screen", () => {
    render(<Login />);
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/legal/privacy.html");
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/legal/eula.html");
    expect(screen.getByText("Company Hub by Rococo Creative")).toBeInTheDocument();
  });
});
