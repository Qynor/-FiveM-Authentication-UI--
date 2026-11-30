import { createApp } from "vue";
import { forms } from "./form.js";

const emptyForm = () => ({
  name: "",
  password: "",
  confirm: "",
  email: "",
  promo: "",
});

const NAME_RE = /^[\p{L}\p{N}_.-]{3,32}$/u;
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const MIN_PASSWORD = 8;

createApp({
  data() {
    return {
      mode: "login",
      checkbox: false,
      form: emptyForm(),
      errors: {}, // keys: field names, "checkbox", "common"
      success: "",
      loading: false,
    };
  },
  computed: {
    title() {
      return this.mode === "login" ? "authorization" : "registration";
    },
    fields() {
      return forms[this.mode];
    },
  },
  methods: {
    switchMode() {
      this.mode = this.mode === "login" ? "register" : "login";
      this.errors = {};
      this.success = "";
      this.checkbox = false;
      this.form.password = "";
      this.form.confirm = "";
    },
    clearError(key) {
      if (this.errors[key] || this.errors.common) {
        const { [key]: _field, common: _common, ...rest } = this.errors;
        this.errors = rest;
      }
    },
    toggleCheckbox() {
      this.checkbox = !this.checkbox;
      this.clearError("checkbox");
    },
    validate() {
      const errors = {};
      const f = this.form;

      for (const field of this.fields) {
        const value = String(f[field.name] ?? "").trim();
        if (field.name !== "promo" && !value) {
          errors[field.name] = "Required field";
        }
      }

      if (this.mode === "register") {
        if (!errors.name && !NAME_RE.test(f.name.trim())) {
          errors.name = "3–32 characters: letters, digits, _ . -";
        }
        if (!errors.email && !EMAIL_RE.test(f.email.trim())) {
          errors.email = "Invalid email";
        }
        if (!errors.password && f.password.length < MIN_PASSWORD) {
          errors.password = `At least ${MIN_PASSWORD} characters`;
        }
        if (!errors.confirm && f.password !== f.confirm) {
          errors.confirm = "Passwords do not match";
        }
        if (!this.checkbox) {
          errors.checkbox = "You must accept the rules";
        }
      }

      this.errors = errors;
      return Object.keys(errors).length === 0;
    },
    buildPayload() {
      const f = this.form;
      if (this.mode === "login") {
        return {
          name: f.name.trim(),
          password: f.password,
          remember: this.checkbox,
        };
      }
      return {
        name: f.name.trim(),
        password: f.password,
        email: f.email.trim(),
        promo: f.promo.trim(),
        terms: this.checkbox,
      };
    },
    async onSubmit() {
      if (this.loading) return;
      this.success = "";
      if (!this.validate()) return;

      this.loading = true;
      try {
        const url = this.mode === "login" ? "/api/login" : "/api/register";
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(this.buildPayload()),
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          // the server may return per-field errors: { errors: { email: "..." } }
          const fieldErrors = data.errors || {};
          this.errors = Object.keys(fieldErrors).length
            ? fieldErrors
            : { common: data.message || "Server error" };
          return;
        }

        if (this.mode === "register") {
          const name = this.form.name.trim();
          this.switchMode();
          this.form.name = name;
          this.success = "Account created. You can sign in now.";
        } else {
          this.success = `Welcome back, ${data.user?.name ?? "friend"}!`;
          this.resetForm();
        }
      } catch {
        this.errors = { common: "Unable to connect to the server" };
      } finally {
        this.loading = false;
      }
    },
    resetForm() {
      this.form = emptyForm();
      this.checkbox = false;
      this.errors = {};
    },
  },
}).mount("#app");
