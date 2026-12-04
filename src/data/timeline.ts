export interface TimelineMoment {
  year: string;
  title: string;
  body: string;
}

export const TIMELINE: TimelineMoment[] = [
  {
    year: '1839',
    title: 'The first microphotograph',
    body: 'John Benjamin Dancer puts a page on a microscope slide.',
  },
  {
    year: '1925',
    title: 'Banks go small',
    body: 'Microfilm replaces paper ledgers. The copy outlasts the original.',
  },
  {
    year: '1960',
    title: 'The library in a drawer',
    body: 'Microfiche becomes the standard for archives and government records.',
  },
  {
    year: '1974',
    title: 'The golden age',
    body: 'A newspaper fits in your palm. The reader costs thousands.',
  },
  {
    year: '1994',
    title: 'The database wins',
    body: 'Digital search pushes the desk reader into the surplus store.',
  },
  {
    year: '2004',
    title: 'The link rot begins',
    body: 'The archive moves onto servers that will not last.',
  },
  {
    year: '2026',
    title: 'Point the camera',
    body: 'TILES puts the file, the signature, and the reader into the card.',
  },
  {
    year: '2076',
    title: 'The public vault',
    body: 'A hundred-year archive that does not need a company to stay alive.',
  },
];
