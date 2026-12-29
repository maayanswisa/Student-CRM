import { ReportsClient } from "@/components/reports/reports-client";
import { YearlyReport } from "@/components/reports/yearly-report";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DEFAULT_INCOME_CEILING } from "@/lib/income-ceiling";
import { createClient } from "@/lib/supabase/server";

export default async function ReportsPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const ceiling = Number(data.user?.user_metadata?.income_ceiling) || DEFAULT_INCOME_CEILING;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">דוחות</h1>
      <Tabs defaultValue="month">
        <TabsList>
          <TabsTrigger value="month">חודשי</TabsTrigger>
          <TabsTrigger value="year">שנתי</TabsTrigger>
        </TabsList>
        <TabsContent value="month">
          <ReportsClient />
        </TabsContent>
        <TabsContent value="year">
          <YearlyReport savedCeiling={ceiling} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
