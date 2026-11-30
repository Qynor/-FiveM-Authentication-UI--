// Shared icon frame: each icon gets its own gradient id so the DOM has no duplicate ids.
const icon = (id, glyph) => `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45" fill="none">
  <rect width="45" height="45" rx="6" fill="url(#bg_${id})" fill-opacity="0.25"/>
  <rect x="0.75" y="0.75" width="43.5" height="43.5" rx="5.25" stroke-width="1.5" stroke="#5A5875" stroke-opacity="0.51"/>
  ${glyph}
  <defs>
    <linearGradient id="bg_${id}" x1="22.5" y1="0" x2="22.5" y2="45" gradientUnits="userSpaceOnUse">
      <stop stop-color="#3F3D59" stop-opacity="0.72"/>
      <stop offset="1" stop-color="#3F3D59" stop-opacity="0.53"/>
    </linearGradient>
  </defs>
</svg>`;

const icons = {
  user: icon(
    "user",
    `<circle cx="22" cy="18" r="3" stroke="white"/>
     <ellipse cx="22" cy="27" rx="6" ry="3" stroke="white"/>`,
  ),
  lock: icon(
    "lock",
    `<rect x="15.5" y="21" width="14" height="10" rx="2" stroke="white"/>
     <path d="M18.5 21V18a3.5 3.5 0 0 1 7 0v3" stroke="white"/>`,
  ),
  mail: icon(
    "mail",
    `<rect x="14.5" y="16.5" width="16" height="12" rx="2" stroke="white"/>
     <path d="M15 18l7.5 6 7.5-6" stroke="white" stroke-linejoin="round"/>`,
  ),
  promo: icon(
    "promo",
    `<path d="M15 22.5V16.5a1.5 1.5 0 0 1 1.5-1.5H22.5l8 8-7 7-8-8z" stroke="white" stroke-linejoin="round"/>
     <circle cx="19" cy="19" r="1" stroke="white"/>`,
  ),
};

// name: key in `form` and in the payload; typeId: input id (unique within a form).
const nameField = {
  icon: icons.user,
  label: "Name",
  type: "text",
  typeId: "name",
  name: "name",
  autocomplete: "username",
};

export const forms = {
  login: [
    nameField,
    {
      icon: icons.lock,
      label: "Password",
      type: "password",
      typeId: "password",
      name: "password",
      autocomplete: "current-password",
    },
  ],
  register: [
    nameField,
    {
      icon: icons.lock,
      label: "Password",
      type: "password",
      typeId: "password",
      name: "password",
      autocomplete: "new-password",
    },
    {
      icon: icons.lock,
      label: "Confirm password",
      type: "password",
      typeId: "confirm",
      name: "confirm",
      autocomplete: "new-password",
    },
    {
      icon: icons.mail,
      label: "Email",
      type: "email",
      typeId: "email",
      name: "email",
      autocomplete: "email",
    },
    {
      icon: icons.promo,
      label: "Promo (optional)",
      type: "text",
      typeId: "promo",
      name: "promo",
      autocomplete: "off",
    },
  ],
};
