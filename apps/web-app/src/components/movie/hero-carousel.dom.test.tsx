// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HeroCarousel } from "./hero-carousel";
import type { Movie } from "@/lib/catalog/types";
import type { RecentFilm } from "@/lib/latest/types";

vi.mock("@/lib/client/api", () => ({ logEvent: vi.fn() }));
vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener: () => {}, removeEventListener: () => {} }));

const film = (id: number, artwork?: Movie["artwork"]): Movie => ({
  id, tmdbId: null, title: `Film ${id}`, year: 1999, genres: ["Action"], avgRating: 4.2, ratingCount: 100,
  posterPath: null, altPosterPath: null, backdropPath: null, overview: null, source: "movielens-dev", artwork,
});

describe("HeroCarousel artwork", () => {
  it("layers the cached banner and poster over the illustration", () => {
    render(<HeroCarousel movies={[film(1, { poster: "/api/artwork/1/poster", backdrop: "/api/artwork/1/backdrop" })]} />);
    expect(screen.getByTestId("backdrop-image")).toHaveAttribute("src", "/api/artwork/1/backdrop");
    expect(screen.getByTestId("poster")).toHaveAttribute("data-poster-kind", "artwork");
  });
  it("falls back to the illustration when the banner and poster fail", () => {
    render(<HeroCarousel movies={[film(2, { poster: "/api/artwork/2/poster", backdrop: "/api/artwork/2/backdrop" })]} />);
    fireEvent.error(screen.getByTestId("backdrop-image"));
    fireEvent.error(document.querySelector("[data-testid=poster] img")!);
    expect(screen.queryByTestId("backdrop-image")).toBeNull();
    expect(screen.getByTestId("poster")).toHaveAttribute("data-poster-kind", "branded");
  });
  it("renders without artwork (gateway disabled)", () => {
    render(<HeroCarousel movies={[film(3)]} />);
    expect(screen.queryByTestId("backdrop-image")).toBeNull();
    expect(screen.getByTestId("poster")).toHaveAttribute("data-poster-kind", "branded");
  });
});

const recent = (over: Partial<RecentFilm> = {}): RecentFilm => ({ id: "Q1", title: "Recent X", releaseDate: "2026-11-25", sourceUrl: "https://www.wikidata.org/wiki/Q1", ...over });

describe("HeroCarousel source selection", () => {
  it("leads with featured films that carry artwork, not the Wikidata feed", () => {
    render(<HeroCarousel movies={[film(4, { poster: "/api/artwork/4/poster", backdrop: "/api/artwork/4/backdrop" })]} recent={[recent()]} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Film 4");
    expect(screen.getByTestId("hero")).toHaveTextContent("MovieLens average");
    expect(screen.getByTestId("hero")).not.toHaveTextContent("Wikidata");
    expect(screen.getByTestId("backdrop-image")).toHaveAttribute("src", "/api/artwork/4/backdrop");
  });
  it("falls back to the Wikidata feed when no featured film has artwork", () => {
    render(<HeroCarousel movies={[film(5)]} recent={[recent()]} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Recent X");
    expect(screen.getByTestId("hero")).toHaveTextContent("Wikidata");
    expect(screen.getByTestId("hero")).not.toHaveTextContent("MovieLens average");
  });
  it("shows a month-only Wikidata date as a month, never a made-up day", () => {
    render(<HeroCarousel movies={[]} recent={[recent({ releaseDate: "2026-11-01", datePrecision: "month" })]} />);
    expect(screen.getByTestId("hero")).toHaveTextContent("Nov 2026");
    expect(screen.getByTestId("hero")).not.toHaveTextContent("1 Nov 2026");
  });
});
