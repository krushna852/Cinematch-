// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PosterImage } from "./poster-image";

const base = { title: "Heat", year: 1995, genres: ["Crime"], posterPath: null, altPosterPath: null, backdropPath: null };

describe("PosterImage fallback chain (browser behaviour)", () => {
  it("renders the branded SVG when there is no usable path", () => {
    render(<PosterImage movie={base} />);
    expect(screen.getByTestId("poster")).toHaveAttribute("data-poster-kind", "branded");
    expect(screen.getByRole("img", { name: /Heat.*poster not available/ })).toBeInTheDocument();
  });

  it("advances primary -> alternative -> backdrop -> branded as each image errors", () => {
    render(<PosterImage movie={{ ...base, posterPath: "/aaaaaaaaaaaa.jpg", altPosterPath: "/bbbbbbbbbbbb.jpg", backdropPath: "/cccccccccccc.jpg" }} />);
    const kind = () => screen.getByTestId("poster").getAttribute("data-poster-kind");
    expect(kind()).toBe("primary");
    fireEvent.error(screen.getByRole("img", { name: "Poster for Heat" }));
    expect(kind()).toBe("alternative");
    fireEvent.error(screen.getByRole("img", { name: "Poster for Heat" }));
    expect(kind()).toBe("backdrop");
    fireEvent.error(screen.getByRole("img", { name: "Poster for Heat" }));
    expect(kind()).toBe("branded");
  });

  it("ignores malicious paths and reserves the 2:3 frame to avoid layout shift", () => {
    render(<PosterImage movie={{ ...base, posterPath: "//evil.com/x.jpg" }} />);
    expect(screen.getByTestId("poster")).toHaveAttribute("data-poster-kind", "branded");
    expect(screen.getByTestId("poster")).toHaveClass("poster-frame");
  });

  it("sets explicit dimensions, lazy loading by default and eager+high priority when requested", () => {
    const { unmount } = render(<PosterImage movie={{ ...base, posterPath: "/aaaaaaaaaaaa.jpg" }} />);
    const img = screen.getByRole("img", { name: "Poster for Heat" });
    expect(img).toHaveAttribute("loading", "lazy");
    expect(img).toHaveAttribute("width");
    expect(img).toHaveAttribute("height");
    unmount();
    render(<PosterImage movie={{ ...base, posterPath: "/aaaaaaaaaaaa.jpg" }} priority />);
    expect(screen.getByRole("img", { name: "Poster for Heat" })).toHaveAttribute("loading", "eager");
  });
});
