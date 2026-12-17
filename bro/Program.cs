// XYZ-simulator: lille "bro" der viser simulatoren i browseren.
// - Webserver til app-mappen og settings.json.
// - /api/plc: tilstand fra PLCSIM Advanced (se PlcLink.cs).
// - /api/skriv: knapper i browseren skriver til PLC'en (kun grundprogrammets knapper og "Mit program").
// - /api/tags: alle variabler i det loadede program. /api/mitprogram: elevens egne felter (mitprogram.json).
//
// Bygges af start.bat med den C#-compiler, der følger med Windows (.NET Framework 4.x).
// Derfor kun C# 5-syntaks her (ingen $"..."-strenge, ingen ?.-operator osv.).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace XYZSimulator
{
    class Program
    {
        static string rootDir;
        static string appDir;

        static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".js",   "text/javascript; charset=utf-8" },
            { ".css",  "text/css; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" },
            { ".png",  "image/png" },
            { ".jpg",  "image/jpeg" },
            { ".svg",  "image/svg+xml" },
            { ".ico",  "image/x-icon" },
            { ".txt",  "text/plain; charset=utf-8" }
        };

        static int Main(string[] args)
        {
            Console.OutputEncoding = Encoding.UTF8;
            Console.Title = "XYZ-simulator";
            AppDomain.CurrentDomain.AssemblyResolve += ResolveSiemensApi;

            rootDir = FindRoot();
            PlcLink.SettingsPath = Path.Combine(rootDir, "settings.json");
            MitProgram.FilePath = Path.Combine(rootDir, "mitprogram.json");
            appDir = Path.GetFullPath(Path.Combine(rootDir, "app"));
            string settingsText = ReadSettingsText();

            int port = 8765;
            Match m = Regex.Match(settingsText, "\"port\"\\s*:\\s*(\\d+)");
            if (m.Success) port = int.Parse(m.Groups[1].Value);
            bool openBrowser = !Regex.IsMatch(settingsText, "\"aabnBrowser\"\\s*:\\s*false");
            if (Array.IndexOf(args, "--ingen-browser") >= 0) openBrowser = false;
            foreach (string a in args)
                if (a.StartsWith("--port=")) int.TryParse(a.Substring(7), out port);

            string url = "http://localhost:" + port + "/";
            HttpListener listener = new HttpListener();
            listener.Prefixes.Add(url);
            try
            {
                listener.Start();
            }
            catch (HttpListenerException ex)
            {
                Console.WriteLine("Kunne ikke starte på port " + port + ": " + ex.Message);
                Console.WriteLine("Måske kører simulatoren allerede i et andet vindue.");
                Console.WriteLine("Luk det, eller skift \"port\" i settings.json.");
                Console.WriteLine();
                Console.WriteLine("Tryk på en tast for at lukke.");
                Console.ReadKey();
                return 1;
            }

            Console.WriteLine("XYZ-simulator kører.");
            Console.WriteLine("Åbn: " + url);
            Console.WriteLine("Mappe: " + rootDir);
            Console.WriteLine();
            Console.WriteLine("Luk dette vindue for at stoppe simulatoren.");

            if (openBrowser)
            {
                try { Process.Start(url); }
                catch (Exception) { Console.WriteLine("Kunne ikke åbne browseren selv. Åbn adressen ovenfor."); }
            }

            while (true)
            {
                HttpListenerContext ctx;
                try { ctx = listener.GetContext(); }
                catch (Exception) { break; }
                ThreadPool.QueueUserWorkItem(o => Handle((HttpListenerContext)o), ctx);
            }
            return 0;
        }

        // Find mappen med settings.json (exe ligger i bin\).
        static string FindRoot()
        {
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            for (int i = 0; i < 4; i++)
            {
                if (File.Exists(Path.Combine(dir, "settings.json"))) return Path.GetFullPath(dir);
                dir = Path.GetFullPath(Path.Combine(dir, ".."));
            }
            return Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
        }

        static string ReadSettingsText()
        {
            try { return File.ReadAllText(Path.Combine(rootDir, "settings.json"), Encoding.UTF8); }
            catch (Exception) { return ""; }
        }

        // Siemens' API-dll ligger ikke ved siden af exe-filen. Find den i PLCSIM Advanced-mappen.
        static Assembly ResolveSiemensApi(object sender, ResolveEventArgs e)
        {
            string name = new AssemblyName(e.Name).Name;
            if (!name.StartsWith("Siemens.Simatic.Simulation", StringComparison.OrdinalIgnoreCase)) return null;
            List<string> bases = new List<string>();
            string cpf86 = Environment.GetEnvironmentVariable("CommonProgramFiles(x86)");
            string cpf = Environment.GetEnvironmentVariable("CommonProgramFiles");
            if (!string.IsNullOrEmpty(cpf86)) bases.Add(Path.Combine(cpf86, @"Siemens\PLCSIMADV\API"));
            if (!string.IsNullOrEmpty(cpf)) bases.Add(Path.Combine(cpf, @"Siemens\PLCSIMADV\API"));
            foreach (string b in bases)
            {
                if (!Directory.Exists(b)) continue;
                string[] dirs = Directory.GetDirectories(b);
                Array.Sort(dirs);
                Array.Reverse(dirs);
                foreach (string d in dirs)
                {
                    string f = Path.Combine(d, name + ".dll");
                    if (File.Exists(f)) return Assembly.LoadFrom(f);
                }
            }
            return null;
        }

        static void Handle(HttpListenerContext ctx)
        {
            HttpListenerResponse res = ctx.Response;
            try
            {
                string path = Uri.UnescapeDataString(ctx.Request.Url.AbsolutePath);
                if (path == "/api/plc")
                {
                    long since = 0;
                    long.TryParse(ctx.Request.QueryString["since"] ?? "0", out since);
                    Send(res, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(PlcLink.StateJson(since)));
                    return;
                }
                if (path == "/api/tags")
                {
                    Send(res, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(PlcLink.TagsJson()));
                    return;
                }
                if (path == "/api/mitprogram" && ctx.Request.HttpMethod == "GET")
                {
                    Send(res, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(PlcLink.MitJson()));
                    return;
                }
                if (path == "/api/mitprogram" && ctx.Request.HttpMethod == "POST")
                {
                    string mb;
                    using (StreamReader r = new StreamReader(ctx.Request.InputStream, Encoding.UTF8)) mb = r.ReadToEnd();
                    string err;
                    try { err = PlcLink.SaveMit(Json.ParseObject(mb)); }
                    catch (Exception ex) { err = ex.Message; }
                    string reply = err == null ? "{\"ok\":true}" : "{\"ok\":false,\"fejl\":" + Json.Q(err) + "}";
                    Send(res, err == null ? 200 : 400, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(reply));
                    return;
                }
                if (path == "/api/skriv" && ctx.Request.HttpMethod == "POST")
                {
                    string body;
                    using (StreamReader r = new StreamReader(ctx.Request.InputStream, Encoding.UTF8)) body = r.ReadToEnd();
                    string err;
                    try { err = PlcLink.Write(Json.ParseObject(body)); }
                    catch (Exception ex) { err = ex.Message; }
                    string reply = err == null ? "{\"ok\":true}" : "{\"ok\":false,\"fejl\":" + Json.Q(err) + "}";
                    Send(res, err == null ? 200 : 400, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(reply));
                    return;
                }
                string file;
                if (path == "/settings.json")
                {
                    file = Path.Combine(rootDir, "settings.json");
                }
                else
                {
                    if (path == "/") path = "/index.html";
                    file = Path.GetFullPath(Path.Combine(appDir, path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar)));
                    if (!file.StartsWith(appDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    {
                        Send(res, 403, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Ingen adgang"));
                        return;
                    }
                }

                if (!File.Exists(file))
                {
                    Send(res, 404, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Findes ikke: " + path));
                    return;
                }

                string type;
                if (!Mime.TryGetValue(Path.GetExtension(file), out type)) type = "application/octet-stream";
                Send(res, 200, type, File.ReadAllBytes(file));
            }
            catch (Exception ex)
            {
                try { Send(res, 500, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes(ex.Message)); }
                catch (Exception) { }
            }
            finally
            {
                try { res.Close(); } catch (Exception) { }
            }
        }

        static void Send(HttpListenerResponse res, int status, string type, byte[] body)
        {
            res.StatusCode = status;
            res.ContentType = type;
            res.Headers["Cache-Control"] = "no-store";
            res.ContentLength64 = body.Length;
            res.OutputStream.Write(body, 0, body.Length);
        }
    }
}
