// "Mit program": de knapper og visninger, hver elev selv vælger til sit eget program.
// Gemmes i mitprogram.json ved siden af settings.json. Der kan ligge flere programmer;
// broen vælger automatisk det, hvis variabler findes i det program, der er loadet i PLCSIM.

using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace XYZSimulator
{
    class Felt
    {
        public string Tekst = "";
        public string Tag = "";
        public string Type = "visning"; // knap, vippe, tal, visning
        public double Min = 0, Max = 100;
        public string Enhed = "";
        public int Puls = 300;
    }

    class Profil
    {
        public string Navn = "";
        public List<Felt> Felter = new List<Felt>();
    }

    static class MitProgram
    {
        public static string FilePath;
        static readonly object Lk = new object();
        static List<Profil> profiler = new List<Profil>();
        static DateTime fileTime = DateTime.MinValue;
        static int aktiv = -1;
        static string forslag = "Mit program";

        static readonly string[] Typer = { "knap", "vippe", "tal", "visning" };

        // Læs filen igen, hvis den er ændret på disken. Returnerer true ved ændring.
        public static bool Reload()
        {
            DateTime t = File.Exists(FilePath) ? File.GetLastWriteTimeUtc(FilePath) : DateTime.MinValue;
            lock (Lk)
            {
                if (t == fileTime) return false;
                fileTime = t;
                profiler = Parse(t == DateTime.MinValue ? "" : SafeRead());
                return true;
            }
        }

        static string SafeRead()
        {
            try { return File.ReadAllText(FilePath, Encoding.UTF8); } catch (Exception) { return ""; }
        }

        static List<Profil> Parse(string text)
        {
            List<Profil> list = new List<Profil>();
            Dictionary<string, object> root;
            try { root = Json.ParseObject(text); } catch (Exception) { return list; }
            foreach (Dictionary<string, object> p in Json.ObjList(root, "programmer"))
                list.Add(ParseProfil(p));
            return list;
        }

        static Profil ParseProfil(Dictionary<string, object> p)
        {
            Profil pr = new Profil();
            pr.Navn = Json.Str(p, "navn", "Mit program");
            foreach (Dictionary<string, object> f in Json.ObjList(p, "felter"))
            {
                Felt fe = new Felt();
                fe.Tag = Json.Str(f, "tag", "").Trim();
                if (fe.Tag.Length == 0) continue;
                fe.Tekst = Json.Str(f, "tekst", fe.Tag);
                fe.Type = Json.Str(f, "type", "visning");
                if (Array.IndexOf(Typer, fe.Type) < 0) fe.Type = "visning";
                fe.Min = Json.Num(f, "min", 0);
                fe.Max = Json.Num(f, "max", 100);
                if (fe.Max <= fe.Min) fe.Max = fe.Min + 1;
                fe.Enhed = Json.Str(f, "enhed", "");
                fe.Puls = (int)Math.Max(50, Math.Min(5000, Json.Num(f, "puls", 300)));
                pr.Felter.Add(fe);
            }
            return pr;
        }

        // Vælg det gemte program, der passer bedst til variablerne i PLC'en.
        // userTop: navne på de øverste niveauer (DB'er/tags) der IKKE er fra grundprogrammet.
        public static void Choose(HashSet<string> alleTags, List<string> userTop)
        {
            lock (Lk)
            {
                aktiv = -1;
                int best = 0;
                for (int i = 0; i < profiler.Count; i++)
                {
                    int hit = 0;
                    foreach (Felt f in profiler[i].Felter) if (alleTags.Contains(f.Tag)) hit++;
                    if (hit > best) { best = hit; aktiv = i; }
                }
                forslag = userTop.Count > 0 ? string.Join(" + ", userTop.GetRange(0, Math.Min(2, userTop.Count)).ToArray()) : "Mit program";
            }
        }

        public static List<Felt> AktiveFelter()
        {
            lock (Lk) { return aktiv >= 0 ? new List<Felt>(profiler[aktiv].Felter) : new List<Felt>(); }
        }

        public static string Json_()
        {
            lock (Lk)
            {
                StringBuilder sb = new StringBuilder();
                Profil p = aktiv >= 0 ? profiler[aktiv] : null;
                sb.Append("{\"navn\":").Append(Json.Q(p != null ? p.Navn : forslag));
                sb.Append(",\"gemt\":").Append(Json.B(p != null));
                sb.Append(",\"felter\":");
                AppendFelter(sb, p != null ? p.Felter : new List<Felt>());
                sb.Append('}');
                return sb.ToString();
            }
        }

        static void AppendFelter(StringBuilder sb, List<Felt> felter)
        {
            sb.Append('[');
            for (int i = 0; i < felter.Count; i++)
            {
                Felt f = felter[i];
                if (i > 0) sb.Append(',');
                sb.Append("{\"tekst\":").Append(Json.Q(f.Tekst)).Append(",\"tag\":").Append(Json.Q(f.Tag))
                  .Append(",\"type\":").Append(Json.Q(f.Type));
                if (f.Type == "tal") sb.Append(",\"min\":").Append(Json.N(f.Min)).Append(",\"max\":").Append(Json.N(f.Max));
                if (f.Enhed.Length > 0) sb.Append(",\"enhed\":").Append(Json.Q(f.Enhed));
                if (f.Type == "knap") sb.Append(",\"puls\":").Append(f.Puls);
                sb.Append('}');
            }
            sb.Append(']');
        }

        // Gem felterne for det program, der er loadet nu (opretter et nyt, hvis intet passede).
        public static string Save(Dictionary<string, object> req)
        {
            Profil ny = ParseProfil(req);
            lock (Lk)
            {
                if (aktiv >= 0) { profiler[aktiv] = ny; }
                else { profiler.Add(ny); aktiv = profiler.Count - 1; }
                StringBuilder sb = new StringBuilder();
                sb.Append("{\n  \"programmer\": [\n");
                for (int i = 0; i < profiler.Count; i++)
                {
                    if (i > 0) sb.Append(",\n");
                    sb.Append("    {\"navn\": ").Append(Json.Q(profiler[i].Navn)).Append(", \"felter\": ");
                    AppendFelter(sb, profiler[i].Felter);
                    sb.Append('}');
                }
                sb.Append("\n  ]\n}\n");
                try
                {
                    File.WriteAllText(FilePath, sb.ToString(), new UTF8Encoding(false));
                    fileTime = File.GetLastWriteTimeUtc(FilePath);
                }
                catch (Exception ex) { return "Kunne ikke gemme " + Path.GetFileName(FilePath) + ": " + ex.Message; }
            }
            return null;
        }
    }
}
