import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequirePermission } from '../auth/permission.decorator';
import { CreateFollowupDto } from './dto/create-followup.dto';
import { CreateManualProposalDto } from './dto/create-manual-proposal.dto';
import { ListProposalsDto } from './dto/list-proposals.dto';
import { ProposalAnalyticsDto } from './dto/proposal-analytics.dto';
import { SetFollowupsEnabledDto } from './dto/set-followups-enabled.dto';
import { UpdateFollowupDto } from './dto/update-followup.dto';
import { UpdateProposalDto } from './dto/update-proposal.dto';
import { ProposalFollowupService } from './proposal-followup.service';
import { ProposalService } from './proposal.service';

type AuthRequest = Request & { user: { id: string } };

@ApiTags('Proposals')
@ApiBearerAuth('jwt')
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('proposals')
export class ProposalController {
  constructor(
    private readonly proposalService: ProposalService,
    private readonly followupService: ProposalFollowupService,
  ) {}

  @Get()
  @RequirePermission('proposals:view')
  @ApiOperation({ summary: 'List proposals (filterable + paginated)' })
  @ApiResponse({ status: 200 })
  list(@Query() dto: ListProposalsDto) {
    return this.proposalService.list(dto);
  }

  @Post()
  @RequirePermission('proposals:create')
  @ApiOperation({ summary: 'Create a proposal manually (no job post)' })
  @ApiResponse({ status: 201, description: 'Proposal created' })
  create(@Body() dto: CreateManualProposalDto, @Req() req: AuthRequest) {
    return this.proposalService.createManual(dto, req.user.id);
  }

  @Get('analytics')
  @RequirePermission('proposals:view')
  @ApiOperation({ summary: 'Proposals analytics snapshot' })
  @ApiResponse({ status: 200 })
  analytics(@Query() dto: ProposalAnalyticsDto) {
    return this.proposalService.analytics(dto);
  }

  @Get(':id')
  @RequirePermission('proposals:view')
  @ApiOperation({ summary: 'Get a proposal by ID' })
  @ApiResponse({ status: 200, description: 'Proposal found' })
  @ApiResponse({ status: 404, description: 'Proposal not found' })
  findOne(@Param('id') id: string) {
    return this.proposalService.findOne(id);
  }

  @Put(':id')
  @RequirePermission('proposals:update')
  @ApiOperation({ summary: 'Update proposal' })
  @ApiResponse({ status: 200, description: 'Proposal updated' })
  @ApiResponse({ status: 404, description: 'Proposal not found' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProposalDto,
    @Req() req: AuthRequest,
  ) {
    return this.proposalService.update(id, dto, req.user.id);
  }

  @Delete(':id')
  @RequirePermission('proposals:delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a proposal' })
  @ApiResponse({ status: 204, description: 'Proposal deleted' })
  @ApiResponse({ status: 404, description: 'Proposal not found' })
  remove(@Param('id') id: string) {
    return this.proposalService.remove(id);
  }

  @Patch(':id/followups-enabled')
  @RequirePermission('proposals:manage_followup')
  @ApiOperation({ summary: 'Toggle follow-up tracking for a proposal' })
  @ApiResponse({ status: 200, description: 'Updated' })
  @ApiResponse({ status: 404, description: 'Proposal not found' })
  setFollowupsEnabled(
    @Param('id') id: string,
    @Body() dto: SetFollowupsEnabledDto,
  ) {
    return this.proposalService.setFollowupsEnabled(id, dto.enabled);
  }

  // ── Follow-ups ────────────────────────────────────────────────

  @Get(':id/followups')
  @RequirePermission('proposals:view')
  @ApiOperation({ summary: 'List follow-ups for a proposal' })
  listFollowups(@Param('id') id: string) {
    return this.followupService.list(id);
  }

  @Post(':id/followups')
  @RequirePermission('proposals:update')
  @ApiOperation({ summary: 'Record a follow-up on a proposal' })
  createFollowup(
    @Param('id') id: string,
    @Body() dto: CreateFollowupDto,
    @Req() req: AuthRequest,
  ) {
    return this.followupService.create(id, dto, req.user.id);
  }

  @Put(':id/followups/:followupId')
  @RequirePermission('proposals:update')
  @ApiOperation({ summary: 'Update a follow-up' })
  updateFollowup(
    @Param('id') id: string,
    @Param('followupId') followupId: string,
    @Body() dto: UpdateFollowupDto,
  ) {
    return this.followupService.update(id, followupId, dto);
  }

  @Delete(':id/followups/:followupId')
  @RequirePermission('proposals:update')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a follow-up' })
  removeFollowup(
    @Param('id') id: string,
    @Param('followupId') followupId: string,
  ) {
    return this.followupService.remove(id, followupId);
  }
}
