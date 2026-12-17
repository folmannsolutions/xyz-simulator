// Små hjælpere til JSON: læs settings.json og skriv svar til browseren.

using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Web.Script.Serialization;

namespace XYZSimulator
{
    static class Json
    {
        public static Dictionary<string, object> ParseObject(string text)
        {
            if (string.IsNullOrEmpty(text)) return new Dictionary<string, object>();
            JavaScriptSerializer js = new JavaScriptSerializer();
            js.MaxJsonLength = 16 * 1024 * 1024;
            object o = js.DeserializeObject(text);
            Dictionary<string, object> d = o as Dictionary<string, object>;
            return d ?? new Dictionary<string, object>();
        }

        public static Dictionary<string, object> Obj(Dictionary<string, object> d, string key)
        {
            object o;
            if (d != null && d.TryGetValue(key, out o)) return o as Dictionary<string, object>;
            return null;
        }

        public static string Str(Dictionary<string, object> d, string key, string def)
        {
            object o;
            if (d != null && d.TryGetValue(key, out o) && o != null) return Convert.ToString(o, CultureInfo.InvariantCulture);
            return def;
        }

        public static double Num(Dictionary<string, object> d, string key, double def)
        {
            object o;
            if (d != null && d.TryGetValue(key, out o) && o != null)
            {
                try { return Convert.ToDouble(o, CultureInfo.InvariantCulture); } catch (Exception) { }
            }
            return def;
        }

        public static bool Bool(Dictionary<string, object> d, string key, bool def)
        {
            object o;
            if (d != null && d.TryGetValue(key, out o) && o is bool) return (bool)o;
            return def;
        }

        // En streng eller en liste af strenge -> liste.
        public static List<string> StrList(Dictionary<string, object> d, string key)
        {
            List<string> res = new List<string>();
            object o;
            if (d == null || !d.TryGetValue(key, out o) || o == null) return res;
            if (o is string) { res.Add((string)o); return res; }
            IEnumerable e = o as IEnumerable;
            if (e != null) foreach (object x in e) if (x != null) res.Add(Convert.ToString(x, CultureInfo.InvariantCulture));
            return res;
        }

        public static List<Dictionary<string, object>> ObjList(Dictionary<string, object> d, string key)
        {
            List<Dictionary<string, object>> res = new List<Dictionary<string, object>>();
            object o;
            if (d == null || !d.TryGetValue(key, out o) || o == null) return res;
            IEnumerable e = o as IEnumerable;
            if (e != null && !(o is string)) foreach (object x in e) { Dictionary<string, object> xd = x as Dictionary<string, object>; if (xd != null) res.Add(xd); }
            return res;
        }

        // ---- Skrivning ----
        public static string Q(string s)
        {
            if (s == null) return "null";
            StringBuilder sb = new StringBuilder(s.Length + 2);
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 32) sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }

        public static string N(double v)
        {
            if (double.IsNaN(v) || double.IsInfinity(v)) return "null";
            return Math.Round(v, 4).ToString("R", CultureInfo.InvariantCulture);
        }

        public static string B(bool v) { return v ? "true" : "false"; }
    }
}
