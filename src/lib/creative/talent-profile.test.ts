import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detailsFromTalent, INHERITED_PORTFOLIO_LIMIT, resolveModelDetails } from './talent-profile.ts';

const talent = {
  bio: '  Leeds-based model.  ',
  location: 'Leeds, UK',
  industry_details: { height: "5'10", chest: '90 cm', waist: '', shoe_size: 'UK 7', hair_colour: 'Black', unknown_key: 'x' },
  portfolio: [
    { url: 'https://cdn.example/a.jpg', type: 'image' },
    { url: '/images/b.jpg' },
    { url: 'https://cdn.example/clip.mp4', type: 'video' },
    { url: 'http://insecure.example/c.jpg', type: 'image' },
    { title: 'no url' },
  ],
};

test('the talent profile supplies measurements under the Creative labels, bio, photos and location', () => {
  const d = detailsFromTalent(talent);
  assert.deepEqual(d.measurements, { Height: "5'10", 'Chest/Bust': '90 cm', 'Shoe size': 'UK 7', Hair: 'Black' });
  assert.equal(d.bio, 'Leeds-based model.');
  assert.deepEqual(d.portfolio, ['https://cdn.example/a.jpg', '/images/b.jpg']); // no video, no http://, no blank
  assert.equal(d.location, 'Leeds, UK');
});

test('a blank Creative profile shows the talent profile', () => {
  const d = resolveModelDetails({ measurements: {}, public_bio: null, portfolio_urls: [], base_location: '' }, talent);
  assert.equal(d.bio, 'Leeds-based model.');
  assert.equal(d.measurements.Height, "5'10");
  assert.equal(d.portfolio.length, 2);
  assert.equal(d.location, 'Leeds, UK');
  // No Creative profile at all behaves the same
  assert.deepEqual(resolveModelDetails(null, talent), d);
});

test('Creative values override field by field; the portfolio is all or nothing', () => {
  const d = resolveModelDetails(
    {
      measurements: { Height: '178 cm', 'Suit size': '40R', Waist: '  ' },
      public_bio: 'Short bio for brands.',
      portfolio_urls: ['/images/brand.jpg'],
      base_location: 'London',
    },
    talent
  );
  assert.deepEqual(d.measurements, { Height: '178 cm', 'Chest/Bust': '90 cm', 'Suit size': '40R', 'Shoe size': 'UK 7', Hair: 'Black' });
  assert.deepEqual(Object.keys(d.measurements), ['Height', 'Chest/Bust', 'Suit size', 'Shoe size', 'Hair']); // form order
  assert.equal(d.bio, 'Short bio for brands.');
  assert.deepEqual(d.portfolio, ['/images/brand.jpg']);
  assert.equal(d.location, 'London');
});

test('a talent with nothing filled in gives nothing, and odd data is ignored', () => {
  assert.deepEqual(detailsFromTalent({}), { measurements: {}, bio: null, portfolio: [], location: null });
  assert.deepEqual(detailsFromTalent({ industry_details: null, portfolio: 'not a list', bio: '   ' }).portfolio, []);
  const many = Array.from({ length: 30 }, (_, i) => ({ url: `/images/${i}.jpg` }));
  assert.equal(detailsFromTalent({ portfolio: many }).portfolio.length, INHERITED_PORTFOLIO_LIMIT);
});
