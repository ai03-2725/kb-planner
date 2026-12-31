export interface ThirdPartyPackageLicense {
  name: string;
  version?: string;
  category: "Library" | "Font" | "Reference";
  license: "MIT" | "Apache-2.0" | "OFL-1.1" | "BSL-1.0";
  author: string;
  url: string;
  notes?: string;
}

export const THIRD_PARTY_LICENSES: readonly ThirdPartyPackageLicense[] = [

  // Reference Specifications & Footprints
  {
    name: "ai03-2725/MX_V2i.pretty",
    category: "Reference",
    license: "MIT",
    author: "Copyright (c) ai03 Design Studio",
    url: "https://github.com/ai03-2725/MX_V2i.pretty",
    notes: "Modular KiCad 10 keyswitch and stabilizer footprint library bundled for PCB starter project generation.",
  },
  {
    name: "keebio/Keebio-Parts.pretty",
    category: "Reference",
    license: "MIT",
    author: "Copyright (c) 2018 Keebio",
    url: "https://github.com/keebio/Keebio-Parts.pretty",
    notes: "Reference plate cutout dimensions for Kailh Choc V1 stabilizers",
  },
  {
    name: "Keebio Plate Generator",
    category: "Reference",
    license: "MIT",
    author: "Copyright (c) 2026 Keebio",
    url: "https://github.com/keebio/kb-plategen",
    notes: "Reference plate cutout dimensions for Kailh Choc V2 plate-mounted stabilizers"
  },
  {
    name: "Salicylic-acid3/KiCAD_FootPrint",
    category: "Reference",
    license: "MIT",
    author: "Copyright 2020 Salicylic_acid3",
    url: "https://github.com/Salicylic-acid3/KiCAD_FootPrint",
    notes: "Reference plate cutout dimensions for Kailh Choc V2 PCB/plate-mounted stabilizers",
  },

  // Runtime Libraries
  {
    name: "solid-js & @solidjs/web",
    version: "2.0.5",
    category: "Library",
    license: "MIT",
    author: "Ryan Carniato & SolidJS Contributors",
    url: "https://solidjs.com",
    notes: "Fine-grained reactive UI framework and web renderer.",
  },
  {
    name: "decimal.js",
    version: "10.6.0",
    category: "Library",
    license: "MIT",
    author: "Michael Mclaughlin",
    url: "https://github.com/MikeMcl/decimal.js",
    notes: "Arbitrary-precision decimal arithmetic for coordinates and transforms.",
  },
  {
    name: "pdf-lib",
    version: "1.17.1",
    category: "Library",
    license: "MIT",
    author: "Andrew Dillon",
    url: "https://pdf-lib.js.org",
    notes: "Client-side true-scale 1:1 vector PDF generation.",
  },
  {
    name: "opentype.js",
    version: "2.0.2",
    category: "Library",
    license: "MIT",
    author: "Frederik De Bleser & Contributors",
    url: "https://opentype.js.org",
    notes: "TrueType/OpenType font parsing and legend vector path outlining.",
  },
  {
    name: "@jsquash/avif",
    version: "2.1.1",
    category: "Library",
    license: "Apache-2.0",
    author: "Jamie Sinclair (bundles libavif / libaom WASM)",
    url: "https://github.com/jamsinclair/jSquash",
    notes: "Lazy-loaded WebAssembly AVIF image encoder.",
  },
  {
    name: "json5",
    version: "2.2.3",
    category: "Library",
    license: "MIT",
    author: "Aseem Kishore & Contributors",
    url: "https://json5.org",
    notes: "JSON5 parsing for Keyboard Layout Editor (KLE) raw-data import.",
  },
  {
    name: "clipper2-ts",
    version: "3.0.1",
    category: "Library",
    license: "BSL-1.0",
    author: "Angus Johnson / Countertype (TypeScript port of Clipper2)",
    url: "https://github.com/countertype/clipper2-ts",
    notes: "Lazy-loaded 2D polygon boolean union and kerf offsetting for plate generation.",
  },
  {
    name: "fflate",
    version: "0.8.4",
    category: "Library",
    license: "MIT",
    author: "Arjun Barrett",
    url: "https://github.com/101arrowz/fflate",
    notes: "Lazy-loaded zlib deflate and ZIP archive packaging for KiCad 10 PCB starter project export.",
  },
  {
    name: "Tailwind CSS",
    version: "4.3.5",
    category: "Library",
    license: "MIT",
    author: "Tailwind Labs, Inc.",
    url: "https://tailwindcss.com",
    notes: "CSS design-token and utility styling compiler.",
  },
  {
    name: "Phosphor Icons (@phosphor-icons/core)",
    version: "2.1.1",
    category: "Library",
    license: "MIT",
    author: "Helena Zhang & Tobias Fried (Phosphor Icons)",
    url: "https://phosphoricons.com",
    notes: "Icon family used throughout the application interface.",
  },

  // Bundled Open-Source Fonts
  {
    name: "DINish (Variable)",
    version: "1.x",
    category: "Font",
    license: "OFL-1.1",
    author: "playbeing (DINish Project Authors)",
    url: "https://github.com/playbeing/dinish",
    notes: "Primary application UI variable typeface (slnt, wdth, wght).",
  },
  {
    name: "Google Sans Flex (@fontsource-variable/google-sans-flex)",
    version: "5.3.5",
    category: "Font",
    license: "OFL-1.1",
    author: "Google Inc.",
    url: "https://fontsource.org/fonts/google-sans-flex",
    notes: "Default rounded keycap legend typeface (pre-instanced static ROND=100 asset).",
  },
  {
    name: "Inter (@fontsource/inter)",
    version: "5.3.2",
    category: "Font",
    license: "OFL-1.1",
    author: "Rasmus Andersson / Inter Project Authors",
    url: "https://fontsource.org/fonts/inter",
  },
  {
    name: "Outfit (@fontsource/outfit)",
    version: "5.3.1",
    category: "Font",
    license: "OFL-1.1",
    author: "Outfit Project Authors",
    url: "https://fontsource.org/fonts/outfit",
  },
  {
    name: "LINE Seed JP (@fontsource/line-seed-jp)",
    version: "5.3.3",
    category: "Font",
    license: "OFL-1.1",
    author: "LY Corporation / LINE Seed Project Authors",
    url: "https://fontsource.org/fonts/line-seed-jp",
  },
  {
    name: "Noto Sans, Noto Sans Symbols, Noto Sans Symbols 2 & Noto Sans Math",
    version: "5.3.1",
    category: "Font",
    license: "OFL-1.1",
    author: "Google Inc. / Noto Project Authors",
    url: "https://fonts.google.com/noto",
    notes: "International script and keyboard Unicode symbol fallback fonts.",
  },
];

export const LICENSE_TEXTS: Record<"MIT" | "Apache-2.0" | "OFL-1.1" | "BSL-1.0", string> = {
  "BSL-1.0": `Boost Software License - Version 1.0 - August 17th, 2003

Permission is hereby granted, free of charge, to any person or organization
obtaining a copy of the software and accompanying documentation covered by
this license (the "Software") to use, reproduce, display, distribute,
execute, and transmit the Software, and to prepare derivative works of the
Software, and to permit third-parties to whom the Software is furnished to
do so, all subject to the following:

The copyright notices in the Software and this entire statement, including
the above license grant, this restriction and the following disclaimer,
must be included in all copies of the Software, in whole or in part, and
all derivative works of the Software, unless such copies or derivative
works are solely in the form of machine-executable object code generated by
a source language processor.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT
SHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE
FOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.`,
  MIT: `MIT License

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
SOFTWARE.`,
  "Apache-2.0": `Apache License, Version 2.0

Licensed under the Apache License, Version 2.0 (the "License"); you may not use
this file except in compliance with the License. You may obtain a copy of the
License at:

    https://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software distributed
under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR
CONDITIONS OF ANY KIND, either express or implied. See the License for the
specific language governing permissions and limitations under the License.`,
  "OFL-1.1": `SIL Open Font License, Version 1.1

Permission is hereby granted, free of charge, to any person obtaining a copy of
the Font Software, to use, study, copy, merge, embed, modify, redistribute, and
sell modified and unmodified copies of the Font Software, subject to the
conditions of the SIL Open Font License 1.1:

1) Neither the Font Software nor any of its individual components, in Original
or Modified Versions, may be sold by itself.
2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy contains
the copyright notice and this license.
3) No Modified Version of the Font Software may use the Reserved Font Name(s)
unless explicit written permission is granted by the Copyright Holder.
4) The name(s) of the Copyright Holder or the Author(s) of the Font Software
shall not be used to promote, endorse or advertise any Modified Version.
5) The Font Software, modified or unmodified, in part or in whole, must be
distributed entirely under this license, and must not be distributed under any
other license.

Full text: https://openfontlicense.org/open-font-license-official-text/`,
};
