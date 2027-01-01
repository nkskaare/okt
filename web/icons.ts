import { createLucideIcon } from "lucide-react";

// People on skis and on a wall, which Lucide does not have. Same grid and lines as Lucide.

/*
The skier and the climber are from coolicons, https://github.com/krystonschwarze/coolicons, with the heads filled as in Lucide.

MIT License

Copyright (c) 2026 Kryston Schwarze

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
export const PersonSkiing = createLucideIcon("person-skiing", [
  ["path", { d: "m12 9-5 3 4 2-2 3", key: "legs" }],
  ["path", { d: "m12 9 4 3", key: "arm" }],
  ["path", { d: "m3 15 15 5c1.5.5 3 0 3-2", key: "ski" }],
  ["path", { d: "m4 5 8 4", key: "body" }],
  ["circle", { cx: "15", cy: "5", r: "1", fill: "currentColor", key: "head" }],
]);
export const PersonClimbing = createLucideIcon("person-climbing", [
  ["path", { d: "m11 10-1 5 4-2 4 4", key: "body" }],
  ["path", { d: "m10 15-1 6", key: "leg" }],
  ["path", { d: "M11 10h4l3-3", key: "arm" }],
  ["path", { d: "m11 10-3 1-2 3", key: "other-arm" }],
  ["path", { d: "M18 3v18", key: "wall" }],
  ["circle", { cx: "12", cy: "5", r: "1", fill: "currentColor", key: "head" }],
]);

/** Drawn for this app. */
export const PersonCrossCountrySkiing = createLucideIcon("person-cross-country-skiing", [
  ["path", { d: "M2 21h17a3 3 0 0 0 3-2", key: "ski" }],
  ["path", { d: "m12 8-2.5 5 4 2-.5 3", key: "body" }],
  ["path", { d: "M9 14.5 7 17l-3 1", key: "leg" }],
  ["path", { d: "m12 8 2.5 3 3.5-1", key: "arm" }],
  ["path", { d: "m18.5 7-1 10", key: "pole" }],
  ["path", { d: "M12 8 8 8.5l-5 5.5", key: "other-pole" }],
  ["circle", { cx: "14", cy: "4", r: "1", fill: "currentColor", key: "head" }],
]);
