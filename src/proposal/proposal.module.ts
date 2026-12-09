import { Module } from '@nestjs/common';

import { LeadModule } from '../lead/lead.module';
import { ProposalFollowupService } from './proposal-followup.service';
import { ProposalController } from './proposal.controller';
import { ProposalService } from './proposal.service';

@Module({
  imports: [LeadModule],
  controllers: [ProposalController],
  providers: [ProposalService, ProposalFollowupService],
  exports: [ProposalService],
})
export class ProposalModule {}
